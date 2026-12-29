# Neuron LLM

Neuron LLM is the verifiable language model at the heart of Neuron Network. It runs on Solana's main network and on Neuron Network, and anyone can run an answer again and get the same bytes. This folder has its math, the tools that convert, score and check models, and the scripts that put it on a chain.

The model's weights sit in a Solana account, and a program works out every word. The math uses whole numbers, so everyone who runs it gets the same answer. The same code in `core/` is built into the program and into the tools here. The program itself is in [apps/chain/programs/neuron_llm](../../apps/chain/programs/neuron_llm), and the [docs page](../../apps/site/docs/llm.html) has how it works, its instructions, its speed and what it cost on mainnet.

Beside it are the [engine](engine/README.md) that writes whole replies at once, the [program](private-machine/README.md) that answers private questions with it (not in use yet), the [spend judge](judge/README.md), and the [scorecard](scorecard/README.md) of every model.

## Use it

```bash
npm run model:fetch               # the small models, checked by SHA-256
npm run model -- float            # the original model's own story, word for word
npm run model -- compare          # where whole numbers and floating point part
npm run model:build-programs
npm run model:test
npm run model:eval                # scores the two small models and writes the scorecard
npm run model:live -- --prompt "Once upon a time"    # a story on a throwaway local chain
```

`fetch.sh` downloads a big model when its variable is set. For each model, convert it, check a story on a local chain, then score it:

```bash
NEURON_FETCH_QWEN3_4B=1 sh packages/model/scripts/fetch.sh
packages/model/target/release/neuron-llm convert --hf qwen3-4b-instruct-2507 --ctx 2048
node packages/model/scripts/story-check.ts --model qwen3-4b-instruct-2507
packages/model/target/release/neuron-llm eval --hf qwen3-4b-instruct-2507 --ctx 2048 --general wikitext2-test.txt --no-float --kernel ref
npm run model:scorecard
```

`--no-float` leaves out the float reference, which takes about an hour and a half for a 1.7-billion model on a laptop and about 16 GB of memory for the 4-billion one.

## A model in the billions

A model whose layers are over 10 MiB needs a chain that was created with room for it ([big models](../../apps/chain/README.md#big-models)), and Qwen3 needs [wide models](../../apps/chain/README.md#wide-models) as well. Both are set when a chain is made, and the live chain was made without them, so there a big model runs on the [model lane](../../apps/chain/README.md#the-model-lane).

| Model | Variable | Download | On chain |
|---|---|---|---|
| `smollm2-1.7b-instruct` | `NEURON_FETCH_SMOLLM2_1_7B` | 3.4 GB | 1.72 GB |
| `qwen3-1.7b` | `NEURON_FETCH_QWEN3_1_7B` | 4.1 GB | 1.73 GB |
| `qwen3-4b-instruct-2507` | `NEURON_FETCH_QWEN3_4B` | 8.1 GB | 4.04 GB |

### Balancing

The program rounds every vector to 8 bits, scaled by its largest entry. In SmolLM2-1.7B a few entries are far louder than the rest, so the rest loses its detail. The converter evens them out first, by powers of two that cancel out. In float it stays the same model, bit for bit, and nothing changes on chain.

| SmolLM2-1.7B-Instruct, bits per byte (lower is better) | General English | Kids' stories |
|---|---|---|
| As published, on the chain's math | 1.482 | 0.675 |
| Balanced, on the chain's math | **1.005** | **0.566** |
| In float, the same either way | 0.975 | 0.555 |

`neuron-llm balance --hf smollm2-1.7b-instruct --ctx 2048` measures the powers and writes them to `balance/`. Every command then applies that file, so everyone converts to the same bytes. `--no-balance` loads a model as published. The other models have no file there and need none.

### Qwen3

Qwen3 thinks out loud before it answers, unless its reply opens with an empty thought. Conversations here open replies that way, because every word it thinks costs compute.

| Bits per byte (lower is better) | General English | Kids' stories |
|---|---|---|
| Qwen3-1.7B on the chain's math | 1.156 | 0.730 |
| Qwen3-1.7B in float | 1.133 | 0.718 |
| Qwen3-4B-Instruct-2507 on the chain's math | 1.027 | 0.635 |
| Qwen3-4B-Instruct-2507 in float | 0.989 | 0.596 |

Both predict plain text less well than SmolLM2-1.7B, in float too, so that is the models and not the chain's math. The scores don't measure following instructions, reasoning or code, which is what Qwen3 was trained for. The 4B's float scores come from Hugging Face's `transformers` on the same texts, which gives the same score as the float reference here on Qwen3-1.7B.

## Agent terminal

The live story's server, on a local chain of your own:

```bash
NEURON_FETCH_SMOLLM2=1 sh packages/model/scripts/fetch.sh
packages/model/target/release/neuron-llm convert --hf smollm2-360m-instruct --ctx 2048
npm run api                                  # the feed is on :4174, for apps/site/story
npm run api -- --lane                        # the same on the model lane
node packages/model/scripts/story-check.ts   # a scripted story, every reply checked against this machine
```

With `--lane` (or `MODEL_LANE=1`) a line is one transaction, and the node's engine writes the answer into a later block. `LANE_GPU=1` runs the engine on the graphics card.

- **A kept chain that takes the lane on has it for good,** with its history. Leaving `--lane` out later moves the story back to the old path, and the chain keeps the lane.
- **`LANE_AUTHORITY` is read once, when the lane starts.** It is the address of the key that may add models afterwards. Without it, no model can ever be [added to that chain](../../apps/chain/README.md#adding-a-model).

## On Solana

| | Devnet | Mainnet |
|---|---|---|
| Since | 2026-12-09 (this file) | 2026-12-15 |
| Can it be changed? | The deployer's key can upgrade it | **Never again.** The upgrade authority was removed on 2026-12-16, so a change needs a new address |

Both run the same file at `BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt`: 153,552 bytes, SHA-256 `026661549f399fd661f930bf3345ead066d9131b53d080ded554f43684a42078`, built from commit `40c06b5`.

- **Make and claim an account in one transaction.** That file is older than a rule in the source: it takes an empty account from whoever names it first. `packages/model-client/chain.ts` does this right. A conversation with its memory in parts (`session.ts` there) takes several transactions to make, so it needs a newer build, or a chain that takes transactions from nobody else.
- **That exact file rebuilds in the folder it was built in and nowhere else,** because the folder changes the compiled code. A build in a fixed folder, such as `solana-verify`'s Docker image, lets anyone rebuild the next one.

### Deploying

The mainnet line is for a new address, because the program at today's address can't be changed.

```bash
BUILD=1 sh packages/model/scripts/deploy.sh devnet                                    # build, then deploy
SO=<the file> YES=1 RPC_URL=<rpc> sh packages/model/scripts/deploy.sh mainnet-beta    # spends real SOL
node packages/model/scripts/run-chain.ts --cluster devnet --greedy                    # locks the model once, then a checked story
```

- It needs Solana CLI 4.3 or newer, and the keys `<cluster>-deployer.json` and `neuron_llm-program.json` in `~/.config/neuron/`.
- It prints the plan first: the balance, the file's size and hash, first deploy or upgrade, and the deposits. On mainnet it stops there unless `YES=1` is set.
- It writes the file into a buffer, reads the buffer back and compares it, and deploys once they match. Don't deploy in one step through an RPC provider instead. On mainnet none of the file's pieces landed that way, and the tool sent its last step anyway.
- Rehearse on a local validator first, with `RPC_URL=http://127.0.0.1:18899` and `localnet`. `--clone-feature-set --url mainnet-beta` gives the validator mainnet's features.
- `run-chain.ts` keeps the accounts it made in `packages/model/weights/<cluster>-state.json`, which git ignores.

To get a deposit back, `node packages/model/scripts/close.ts <account> --cluster devnet` shows what an account is, and `--yes` closes it. That works for a story's account or an upload that was never finished. A finished model can't be closed. An account in the state file needs `--force`, because the site links to it.

### Check a story

```bash
npm run model:replay               # the first story on Solana's devnet
npm run model:replay -- --session FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx --cluster mainnet-beta  # the first on mainnet
npm run model:replay -- --quick    # the accounts alone: a few seconds
npm run model:replay -- --session <address> [--cluster devnet|mainnet-beta|localnet] [--url <rpc>]
```

It checks a story the model wrote on Solana, using the chain and this repository and nothing else. It needs Rust and Node.js 22.18 or newer, and no `npm ci` or weights. It reads the model, the prompt and every transaction from Solana, runs the same steps here, and compares three things:

1. Each step wrote the same pieces of words and ended at the same place.
2. The whole story is accounted for, with nothing left over.
3. The story's account holds the same bytes as the one this machine ends with, if it hasn't been closed.

It exits with 0 if all of it is the same, 1 if anything differs, and 2 if it couldn't finish.

- A full check takes about five minutes on Solana's public address, and well under a minute through an RPC of your own (`--url`).
- It compares the chain with this repository's code, and doesn't run the program file that is deployed. `apps/chain/sequencer/tests/llm.rs` compares the program itself with this code.
- It replays what `run-chain.ts` writes, and says so when given anything else. An answer on Neuron Network is checked with `neuron-node check-answer` ([how](../../apps/chain/README.md#checking-one-answer)).

## Profiling

A build of the program with `--features profile` logs what each stage of a layer costs. The test that reads it is `llm_profile` in `apps/chain/sequencer/tests/llm.rs`.
