# Neuron LLM

Neuron LLM is the verifiable language model at the heart of Neuron Network. It runs on Solana's
main network and on Neuron Network, and anyone can run an answer again and get the same bytes.
On Solana its weights sit in an account and a Solana program computes every token, with integer
math so every validator gets the same answer.

| Path | What it is |
|---|---|
| `core/` | `neuron-llm-core`, a `no_std` crate compiled into both the program and the host tools: model and session layouts, Q16 fixed-point math, int8 matmul kernels (reference and packed for SBF bytecode), and the forward pass, one layer per call |
| `core/src/host/` | Host only (feature `host`): llama2.c checkpoint loader, tokenizer, float32 reference (a port of `run.c`), the converter to the on-chain format, and balancing for a big model (below) |
| `cli/` | `neuron-llm`: `float`, `convert`, `balance`, `int`, `compare`, `pieces` |
| `engine/` | `neuron-llm-engine`, which writes whole replies for the model lane ([engine/README.md](engine/README.md)) |
| `judge/` | The spend judge: a small model that reads a payment request, with its training and test data ([judge/README.md](judge/README.md)) |
| `scorecard/` | Every model's measured results ([scorecard/README.md](scorecard/README.md)) |
| `balance/` | A balanced model's exponents, one file per model. The converter reads it |
| `scripts/` | What a person runs: `fetch.sh` downloads the weights and checks their SHA-256, and the others deploy the program, run stories, check them, and close accounts |
| `../../apps/chain/programs/neuron_llm/` | The Solana program. Default build: plain bytecode (Solana). `--features sol-infer`: the rollup's matmul syscall |
| `../../apps/chain/sequencer/tests/llm.rs` | End to end on the real SVM: upload, finalize, generate, compare with the host token for token, and a lockstep check of the whole session after every layer |

```bash
npm run model:fetch
npm run model -- float            # reproduces llama2.c's reference story exactly
npm run model -- compare          # where float and integer diverge
npm run model:build-programs
npm run model:test
```

Measured in the end-to-end test: 1.91 transactions per token in plain bytecode (2.09M CU), 0.25
on the rollup (0.33M CU, with `sol_infer_attn_i8` and `sol_infer_classify_i8`). The build
deployed on Solana averaged 2.85 over a full 255-token story, because it plans each step from
an estimate: devnet and mainnet don't offer the call that reports the compute left. stories15M, which needs two
accounts, runs on the rollup at 1.8 transactions (2.07M CU) per token. Details, the program's instructions and mainnet
costs: `apps/site/docs/llm.html`.

## Scorecard

```bash
npm run model:fetch    # also fetches stories15M, its tokenizer and the held-out stories
npm run model:eval     # scores stories260K and stories15M, then writes packages/model/scorecard/README.md
npm run model -- eval --ckpt stories15M.bin --tok tokenizer.bin  # one model
```

`neuron-llm eval` measures a model on the integer path the program runs (the same `step` and
`logits` code): bits per byte on 300 held-out stories from TinyStories' official validation
split (float32 alongside, to show what the integer math costs), and how its own stories turn
out from fixed prompts and seeds. Results go to `packages/model/scorecard/<model>.json`;
[`scorecard/README.md`](scorecard/README.md) is the table.

## A model in the billions

SmolLM2-1.7B-Instruct (Hugging Face, Apache-2.0, 1.7 billion parameters) converts and runs like the
360M, on a chain created with room for big models (`[upgrades] big_models = true`, see
[apps/chain/README.md](../../apps/chain/README.md#big-models)). One of its layers is 67.3 MB, more than
any account a Solana program is handed, so each layer has an account of its own that the layer
call reads in place. It runs on a local chain. Room for big models is set when a chain is made,
and the live chain was made without it, so there a big model runs on the
[model lane](../../apps/chain/README.md#the-model-lane).

```bash
NEURON_FETCH_SMOLLM2_1_7B=1 sh packages/model/scripts/fetch.sh                             # 3.4 GB, pinned by sha256
packages/model/target/release/neuron-llm convert --hf smollm2-1.7b-instruct --ctx 2048   # 1.72 GB on chain
node packages/model/scripts/story-check.cjs --model smollm2-1.7b-instruct                  # a local chain, every reply checked against the host
packages/model/target/release/neuron-llm eval --hf smollm2-1.7b-instruct --ctx 2048 --general wikitext2-test.txt --no-float --kernel ref   # its scorecard, about 17 minutes
```

On an M4 Pro laptop the chain writes about 5.5 positions a second with it: 13 transactions
a position, 16 to a block. The numbers are in the rollup's README.

### Balancing

The program rounds every vector that goes into a matrix to 8 bits, scaled by the vector's
largest entry. In the 360M that costs little (1.092 bits per byte on general English against
1.077 in float). In the 1.7B a few dimensions of the running state are far louder than the
rest, so the rest is left with a handful of levels, and the loss adds up over 24 layers.
Converted as published, it scored 1.482 on the same text, worse than a model a fifth its
size. Two places in a layer do the damage, the two that read the running state after a norm
(before attention and before the feed-forward step).

Balancing fixes that in the converter. A norm multiplies each dimension by a gain of its own,
and each matrix that reads the result has a column per dimension. Dividing a loud dimension's
gain by a power of two and multiplying its column by the same power leaves every product as
it was, so the float model gives the same bits, and the vector that gets rounded is evener.
The program, the model's format and what a Step costs don't change
(`core/src/host/balance.rs`).

| SmolLM2-1.7B-Instruct, bits per byte | General English | Kids' stories |
|---|---|---|
| Converted as published, on the chain's math | 1.482 | 0.675 |
| Balanced, on the chain's math | **1.005** | **0.566** |
| In float, the same either way | 0.975 | 0.555 |
| SmolLM2-360M-Instruct on the chain's math, for comparison | 1.092 | 0.621 |

Rounding now costs the 1.7B about 3% on general English and 2% on kids' stories. As
published it cost 52% and 22%. The float reference takes about an hour and a half for the
whole scorecard on a laptop, against 17 minutes for the chain's math, so `eval` has
`--no-float` to leave it out.

```bash
packages/model/target/release/neuron-llm balance --hf smollm2-1.7b-instruct --ctx 2048   # writes packages/model/balance/smollm2-1.7b-instruct.nbal
```

The exponents are measured once, on 16 short stories from TinyStories' validation split that
the scorecard doesn't read, and kept in `packages/model/balance/`. Every command that loads the model
applies the file, so everyone converts to the same bytes. `--no-balance` loads the model as
published. A model without a file there (every other model today) is converted as before.

### Qwen3

Qwen3-1.7B (Qwen, Apache-2.0, 1.7 billion parameters) runs on a local chain too. It's built
differently from SmolLM2 in four ways the program had to learn. Its heads are 128 wide
whatever the model's width. It normalizes each head's query and key before RoPE. Its norms use
a smaller epsilon. And its vocabulary has 151,936 tokens, so a token takes four bytes instead
of two and the classifier is too big for one transaction. A chain needs room for wide models
as well as big ones for that (`[upgrades] wide_models = true`, see
[apps/chain/README.md](../../apps/chain/README.md#wide-models)). Every other model runs exactly as before.

```bash
NEURON_FETCH_QWEN3_1_7B=1 sh packages/model/scripts/fetch.sh                  # 4.1 GB, pinned by sha256
packages/model/target/release/neuron-llm convert --hf qwen3-1.7b --ctx 2048   # 1.73 GB on chain
node packages/model/scripts/story-check.cjs --model qwen3-1.7b                # a local chain, every reply checked against the host
packages/model/target/release/neuron-llm eval --hf qwen3-1.7b --ctx 2048 --general wikitext2-test.txt --no-float --kernel ref   # its scorecard, about 20 minutes
```

The tokenizer gives the same tokens as Hugging Face's `tokenizers` on 5.15 million tokens of
test text, and the float reference writes the same text as `transformers` (checked on
Qwen3-0.6B, which has the same shape at a smaller size).

Qwen3 thinks out loud before it answers unless its reply opens with an empty thought, which is
what its own chat template writes when thinking is off. Sessions open replies the same way
(`neuron-llm chat-info` says how), because every word it thinks costs compute.

| Bits per byte (lower is better) | General English | Kids' stories |
|---|---|---|
| Qwen3-1.7B on the chain's math | 1.156 | 0.730 |
| Qwen3-1.7B in float | 1.133 | 0.718 |
| SmolLM2-1.7B-Instruct (balanced) on the chain's math | **1.005** | **0.566** |
| SmolLM2-360M-Instruct on the chain's math | 1.092 | 0.621 |

Qwen3-1.7B predicts plain English and kids' stories less well than SmolLM2-1.7B, and less well
than the 360M that writes the live story. The gap is there in float too, so it's the model,
not the chain's math: on the general English texts `transformers` gives the same 1.1325 bits
per byte as the float reference here. The scorecard measures how well a model predicts
plain text. It doesn't measure following instructions, reasoning or code, which is what
Qwen3 was trained for. Rounding to the chain's math costs it 2% on both, converted as
published, so it needs no balancing.

On an M4 Pro laptop the chain writes about 6 positions a second with it at the start of a
text and 4 near the end of its context, about as fast as SmolLM2-1.7B: 12 to 17 transactions
a position. The numbers are in the rollup's README.

Qwen3-4B-Instruct-2507 (Qwen, Apache-2.0, 4 billion parameters) runs on a local chain the same
way. It's the version of Qwen3-4B trained to answer without thinking first, so its replies open
with nothing extra. Its 36 layers and 38 classifier blocks make 76 parts, so a model may now
have up to 128 (it was 64).

```bash
NEURON_FETCH_QWEN3_4B=1 sh packages/model/scripts/fetch.sh                    # 8.1 GB, pinned by sha256
packages/model/target/release/neuron-llm convert --hf qwen3-4b-instruct-2507 --ctx 2048   # 4.04 GB on chain
node packages/model/scripts/story-check.cjs --model qwen3-4b-instruct-2507    # a local chain, every reply checked against the host
packages/model/target/release/neuron-llm eval --hf qwen3-4b-instruct-2507 --ctx 2048 --general wikitext2-test.txt --no-float --kernel ref   # its scorecard, about 45 minutes
```

| Bits per byte (lower is better) | General English | Kids' stories |
|---|---|---|
| Qwen3-4B-Instruct-2507 on the chain's math | 1.027 | 0.635 |
| Qwen3-4B-Instruct-2507 in float (`transformers`) | 0.989 | 0.596 |
| Qwen3-1.7B on the chain's math | 1.156 | 0.730 |
| SmolLM2-1.7B-Instruct (balanced) on the chain's math | **1.005** | **0.566** |

It predicts both better than Qwen3-1.7B, and general English almost as well as SmolLM2-1.7B,
but kids' stories less well. That holds in float too. Rounding to the chain's math costs it
more than it costs the 1.7B: 4% on general English and 7% on kids' stories, against 2% on both.
It's converted as published, without balancing. Its float scores come from
`transformers`, with the weights kept in bfloat16 and widened to float32 as they're used (on
Qwen3-1.7B that gives exactly the 1.1325 of the float reference here), because the float
reference here needs about 16 GB for this model.

It is slower: a layer of this size takes a transaction of its own, so a position takes 40
transactions, and the chain writes about 2.7 positions a second at the start of a text and 1.7
near the end of its context.

## Live

```bash
npm run model:build-programs
npm run model:live -- --prompt "Once upon a time" --per-block 34  # or --greedy, --seed N, --tokens 256
```

`live.cjs` starts a throwaway `neuron-node` (generated keys, the program at genesis) in
`apps/chain/target/llm-live`, uploads and finalizes the model, starts a session, and sends a
batch of Step transactions on every block while printing tokens as they land. Step
transactions don't name a position, so a batch runs back to back in one block.

## Agent terminal

```bash
NEURON_FETCH_SMOLLM2=1 sh packages/model/scripts/fetch.sh                        # SmolLM2-360M-Instruct, 724 MB
packages/model/target/release/neuron-llm convert --hf smollm2-360m-instruct --ctx 2048
npm run terminal -- --model smollm2-360m-instruct             # live, feed on :4174 for apps/site/story
npm run terminal -- --model smollm2-360m-instruct --turns 60 --seed 12 --record apps/site/story/recorded.json   # the site's replay
npm run terminal -- --model smollm2-360m-instruct --lane      # the same on the model lane (a new local chain)
node packages/model/scripts/story-check.cjs                                      # a scripted story on chain, checked against the host
```

`apps/terminal/server.cjs` runs Lily, Ben, Max and a narrator on a local rollup node. With a chat model
(SmolLM2) the model is placed in the node's first block, the whole story is one session
(`packages/model-client/session.cjs`: append a question, run Steps that bring only the accounts each layer reads,
two blocks' worth in flight without waiting for each other, rewind what the line didn't use), and `neuron-llm encode` is the tokenizer. With
`--model stories15M` or `stories260K` it's the older setup: one session per character,
restarted each turn with the story so far, and the JS tokenizer in `packages/lane-client/tokenizer.cjs`. Try prompts on
the host first with `neuron-llm chat --hf smollm2-360m-instruct --script FILE.json`. See
`apps/site/docs/llm.html#terminal`.

With `--lane` (or `MODEL_LANE=1`) the node's chain has the model lane
([apps/chain/README.md](../../apps/chain/README.md#the-model-lane)), and the story and readers' terminals are
lane conversations (`packages/lane-client/lane.cjs`, which has the same calls as `packages/model-client/session.cjs`'s session). A line is then
one transaction, an Ask, and the node's engine writes the answer into a later block, streaming
its words over `laneSubscribe` meanwhile. With SmolLM2-360M on an M4 Pro, a line took 0.1 to 0.4
seconds in one transaction (283 to 966 Step transactions and 0.9 to 5.8 seconds on the Step path),
and a reader's question 78 ms. Replaying that chain ran all 22 of its answers again and matched.
A kept chain without the lane takes it on from its next block and keeps it for good, history and
all. The story goes on there with a new chapter, and so it does when a later run leaves `--lane`
out. `LANE_GPU=1` runs the engine on the graphics card. `LANE_AUTHORITY` is the address of the key
that may add models to the chain afterwards ([apps/chain/README.md](../../apps/chain/README.md#adding-a-model)).
It is read once, when the lane starts, and without it no model can ever be added.

## Real clusters

```bash
BUILD=1 sh packages/model/scripts/deploy.sh devnet                   # keys: ~/.config/neuron/devnet-deployer.json, neuron_llm-program.json
node packages/model/scripts/run-chain.cjs --cluster devnet --greedy   # uploads + locks the model once (packages/model/weights/devnet-state.json), verified story
```

Devnet and mainnet take a deploy or an upgrade only in the newer program format (sBPFv3), so
`deploy.sh` needs Solana CLI 4.3 or newer (`SOLANA_BIN=<its bin folder>` if the one on `PATH`
is older). `BUILD=1` builds that file into `apps/chain/target/deploy-v3` first; without it the
script deploys the file already there, and `SO=<file>` deploys a given file. It refuses a file
in the older format. Then it goes in three steps, so nothing goes live that isn't the file
byte for byte:

1. It writes the file into a buffer account, sent straight to the leaders.
2. It reads the buffer back and compares it with the file. If pieces are missing it writes
   them again once; if the buffer differs after that, it closes it, which returns the deposit,
   and stops.
3. It deploys or upgrades from the buffer, reads the program back and compares again.

Before step 1 it prints the plan: the deployer's balance, the file's size and SHA-256,
whether it's a first deploy or an upgrade, and the deposits. A bigger file than the deployed
one needs the program's space extended first, by at least 10,240 bytes, in a transaction of
its own; the script does that. On `mainnet-beta` it stops after the plan unless `YES=1` is
set. `RPC_URL` overrides the cluster's endpoint and an API key in it is never printed, and
`PRIORITY_MICROLAMPORTS` sets the priority fee (1000, or 50000 on mainnet). With
`RPC_URL=http://127.0.0.1:18899 sh packages/model/scripts/deploy.sh localnet` and `--cluster localnet --url ...`
the same flow runs against a local `solana-test-validator`.

The script was rehearsed on 2026-12-15 on a 4.4.2 local validator with mainnet's features: a
first deploy, an upgrade with the same file, a build of main's program and an upgrade to it
(155,536 bytes, so it extended first), an upload that lost every piece the first time (written
again, then deployed), and one that wrote the wrong bytes (the buffer closed, its deposit back,
the program untouched). It refuses Solana CLI 3.0 and a file in the older format, and against
mainnet without `YES=1` it showed the plan and spent nothing.

Devnet runs the build from commit `40c06b5`,
which has the session fix from `256e668`, since 2026-12-09 (slot 531276501, 153,552 bytes, SHA-256
`026661549f399fd661f930bf3345ead066d9131b53d080ded554f43684a42078`). Before that upgrade, the
vault's 34 tests and its six-payment run with devnet's judge passed on a 4.4.2 local validator
running that file with devnet's features.

Mainnet has run the same file, byte for byte, since 2026-12-15 (slot 481,939,610), at the same
address. The model is locked in `HR7EHFd9…xd8b` and its first story is `FXKxzetR…agkx`,
checked against the host as it ran and replayed from the chain afterwards (below). The upgrade
authority was the mainnet deployer `3aiys8pV…Ls3L` until 2026-12-16, when it was removed
(transaction `5nNBEYmm…RXLF`), so nobody can upgrade the program any more, `deploy.sh` included; a
change on mainnet would need a new address. `run-chain.cjs` keeps the addresses in `packages/model/weights/mainnet-beta-state.json` (not in
git). Before it went up, the same deploy, upload and story ran on a 4.4.2 local validator with
mainnet's features (`--clone-feature-set --url mainnet-beta`). The deploy was done by hand in
the three steps `deploy.sh` now takes, then the model and a story:

```bash
SO=<the file> YES=1 RPC_URL=<rpc> sh packages/model/scripts/deploy.sh mainnet-beta   # what deploy.sh does now
node packages/model/scripts/run-chain.cjs --cluster mainnet-beta --url <rpc> --greedy --tokens 128 --priority 20000 --concurrency 2 --rate 4
```

The first try went in one step (`solana program deploy --use-rpc`) through an RPC provider.
None of the buffer's pieces landed, yet the CLI sent its final step anyway. Mainnet refused it
with "Detected sbpf_version required by the executable which are not enabled", because it had
read an empty header. The empty buffer was closed and its deposit came back. That's why the
script sends the pieces straight to the leaders and checks the buffer before deploying.

This exact file rebuilds in the folder it was built in and nowhere else. The same source at `40c06b5` gives one of a few
different files depending on the folder it's built in (the folder's path changes the
compiler's internal names, and with them the code's layout). The deployed file was built in
the main checkout on 2026-12-09. A build in a fixed folder, such as `solana-verify`'s Docker
image, lets anyone rebuild the next one.

That file is also older than one rule in the source. Today a new account becomes a model, a
part or a session only in an instruction it signs itself, so nobody else can claim an account
between the transaction that makes it and the one that first uses it, then close it and keep
its deposit. The file on devnet and mainnet takes an empty account from whoever names it
first. `packages/model-client/chain.cjs` makes and claims each account in one transaction, which leaves no gap on
either build. A session with its cache in parts (`packages/model-client/session.cjs`) takes several transactions to
make, so it needs a build with the rule, or a chain that takes transactions from nobody else.

### Check a story

```bash
npm run model:replay               # the first story on Solana's devnet
npm run model:replay -- --session FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx --cluster mainnet-beta  # the first on mainnet
npm run model:replay -- --quick    # the accounts alone: a few seconds
npm run model:replay -- --session <address> [--cluster devnet|mainnet-beta|localnet] [--url <rpc>]
```

`packages/model/scripts/replay.cjs` checks a story the model wrote on Solana, using the chain and this repository
and nothing else. It needs Rust and Node: no `npm ci`, and no weights from `packages/model/scripts/fetch.sh`,
because the model's bytes come from the model account. It reads:

- every transaction on the story's address: StartSession (the prompt, and how words are
  picked) and each Step's log (the word pieces it wrote, how many units it ran, where the
  story stood afterwards);
- the model account that StartSession names;
- the story's account, if it hasn't been closed.

Then it hashes the model's bytes and compares the result with the fingerprint the program
stored, starts a session on this machine with those bytes and that prompt, and runs the
program's own unit loop on it (`neuron-llm replay`, the integer code the program is built
from). Three things have to be the same:

1. Each Step. For the number of units a Step's log says it ran, this machine must write the
   same word pieces and stand at the same position.
2. The whole story. Every unit and every word piece is accounted for, with none left over.
3. The story's account. Its bytes after the owner's address (the word pieces, the numbers
   carried between layers, and every cached key and value) are the bytes of the session this
   machine ends with.

It exits 0 if all of it is the same, 1 if anything differs and 2 if it couldn't finish.
`--keep DIR` keeps what it read and what it made.

For the first story on devnet (`4pRrT19F…SUK1`, 2026-11-21) it reports 275 transactions (one
StartSession and 274 Steps, none failed), 767 units, 123 word pieces, 264,254,916 compute
units, 1,380,000 lamports in fees, and all three the same, down to the account's 72,288
bytes (run on 2026-12-12). For the first story on mainnet (`FXKxzetR…agkx`, 2026-12-15) it
reports 276 transactions (one StartSession and 275 Steps, none failed), 767 units, 123 word
pieces, 255,261,920 compute units, 9,089,120 lamports in fees (with the priority fee that run
set) and all three the same (run on 2026-12-15).

What to know before relying on it:

- The accounts are compared first, in a few seconds. Reading every transaction takes about
  five minutes on Solana's public devnet endpoint, which answers ten `getTransaction` calls
  every ten seconds. An RPC of your own (`--url`) is much faster: the whole check took 16
  seconds through one on 2026-12-12. `--quick` stops after the accounts. A URL given with
  `--url` is never printed, only its host, since it often holds a key.
- The first story's account keeps its cache in an older order. The program that wrote it
  laid the cache out kind by kind (every layer's keys, then every layer's values). Since
  commit `ade1d90` (2026-11-23) a session keeps each layer's regions together, so that a long
  one can be split between accounts. The script tries today's order and then the older one,
  and says which matched. No byte is changed between them, only where each region sits
  (`cache_by_kind` in `packages/model/core/src/host/replay.rs`).
- It compares what the chain recorded with what this repository's code computes. It doesn't
  run the program file that is deployed on devnet, and that program has been upgraded since
  the first story. The tests in `apps/chain/sequencer/tests/llm.rs` are what compare the program's
  bytecode with this code, unit by unit.
- It replays a story started with StartSession and written with Step, on a model kept in one
  account: what `run-chain.cjs` writes. It says so when pointed at a session of another kind,
  such as the live story's on Neuron Network (StartSessionWith, Append, a model in parts). An
  answer on Neuron Network is checked with `neuron-node check-answer`
  ([how](../../apps/chain/README.md#checking-one-answer)).

```bash
node packages/model/scripts/close.cjs <account> --cluster devnet         # dry run: what it is, its deposit, its authority
node packages/model/scripts/close.cjs <account> --cluster devnet --yes   # close it; the deposit goes to the keypair (or --to)
```

`close.cjs` closes a session, or a model whose upload was never finished, and returns the
rent deposit. A finalized model can't be closed. Accounts recorded in
`packages/model/weights/<cluster>-state.json` (the locked model, the verified sessions the site links to)
need `--force`.

## Profiling

The core reports each stage of a layer to a `Probe` (a no-op that compiles away). The
program's `profile` feature reads the compute meter at each stage and logs the totals:

```bash
# build neuron_llm_profile.so / neuron_llm_rollup_profile.so with --features profile[,sol-infer], then:
cargo test --release --manifest-path apps/chain/Cargo.toml -p neuron-sequencer --test llm llm_profile -- --ignored --nocapture
```
