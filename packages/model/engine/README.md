# The model lane's engine

`neuron-llm-engine` writes a model's whole reply in one call, for many sessions at once, on every core of the processor or on a graphics card. It is milestones 1 and 2 of the model lane ([docs/model-lane.md](../../../docs/model-lane.md)). There's no chain change here. A node runs the lane with it (milestone 3, [`apps/chain/node/src/lane`](../../../apps/chain/node/src/lane/README.md)).

`Engine::run` runs sessions until they stop, `run_with` also hears each word as it is written, and `run_picks` hears every pick of the classifier with the hidden state it came from: the words written, then the one that ended the turn. The node hashes those picks into each answer's work fingerprint.

It runs the integer maths of [`neuron-llm-core`](../core), the code the program runs on chain, and leaves every session byte for byte where the Step path leaves it. The Step path is `forward::step`, one unit at a time, which is how the program runs.

## What it does differently

| | The Step path | The engine |
|---|---|---|
| A question | one word at a time | every word of it through a layer together, so each weight is read once for all of them |
| Several sessions | one after another | through each layer together |
| The int8 products | one core | every core |
| The weights | as the model stores them (a row per input) | turned once at start (a row per output), so each output is one dot product over bytes that lie side by side |

Everything else is the core's code, run once for each word: the norms, rounding to 8 bits, RoPE, attention over the session's cache, SiLU, the repetition penalty and the sampling. Three small helpers that `forward.rs` keeps private (`embed`, `recent_tokens` and `choose`) are copied here line for line. The check below would catch any difference. `neuron-llm-core` isn't changed, so the program on Solana is untouched.

## Why the bytes come out the same

Only the int8 products are shared between words and sessions. Every term of a product is an int8 times an int8, at most 2^14 in size. A row has at most 131,071 terms, so no sum can pass what an int32 holds. Whole numbers that can't overflow add up to the same total in any order. It doesn't matter whether a word ran alone or with others, on one core or many, or with the processor's dot-product instructions or a plain loop.

A word's attention reads only its own session's cache, at the positions before it. In each layer every word's keys and values are written before any attention runs, so a question read in one pass sees exactly what it would have seen one word at a time.

## The proof

[`src/check.rs`](src/check.rs) runs the same sessions both ways and compares them:

- **The Step path:** `forward::step` with `matmul::Reference`, the loop the rollup's syscalls run natively.
- **The engine,** in four ways:
  - all sessions together, with rounds of 256 positions;
  - together in reverse order, with rounds of 7;
  - together, with rounds of 1;
  - each session on its own.

The sessions cover these cases:

- greedy and sampled;
- with and without the repetition penalty and a token limit;
- a question of one token;
- a question long enough to be read over several rounds;
- a small context that fills up;
- turns appended after the first, and a turn rewound.

After every turn, every byte of every session must match: its tokens, sampling generator, place, residual and the whole key/value cache. So must the tokens each run wrote.

The answers are then read again in one pass, as written and altered. A conversation that was rewound is read as two texts: up to where it stopped, and the one that went on from the rewind. Many altered texts go in one call, because what is wrong with one says nothing of another.

The tests (`cargo test --release -p neuron-llm-engine`, part of `npm run model:test`) are:

- the kernel against `Reference`, including the longest row at its extremes;
- the check on stories260K and stories15M (skipped without packages/model/weights);
- checking answers in one pass, below;
- the check on any models named in `NEURON_LANE_MODELS`.

Deliberate bugs put into the engine, each a one-line change, were caught. They were a bit flipped in a key's sum, one position left out of one head's attention, the sampling generator nudged at one position, a changed `min_p` at one position, and a large change to one feed-forward value. A one-bit change to a feed-forward value wasn't, because rounding to 8 bits erased it and the session came out the same.

For a converted model of any size:

```bash
cargo build --release --manifest-path packages/model/Cargo.toml -p neuron-llm
packages/model/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --check    # the proof, at that size
packages/model/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --bench    # speeds
packages/model/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --hf qwen3-4b-instruct-2507 --ask "What is the capital of Australia?|Write a haiku about Solana."
```

`npm run model:lane-check` runs `--check` on every converted model in packages/model/weights.

### Checking each card on its own

`--check` stops at the first card that fails. `neuron-node write` has to know which cards are good, so it calls `card_check::check_each` ([`src/card_check.rs`](src/card_check.rs)), which gives a verdict for every card. Each card runs the sessions together and each alone, then its answers are read again in one pass as written and altered, each way of altering shared out over the conversations.

Every card is held to the check's right answers for the model, worked out once on a processor by `reference::work_out` ([`src/reference.rs`](src/reference.rs)): the Step path's run of the sessions, with a SHA-256 of each session's bytes after each turn in place of the bytes, what reading the answers again a layer at a time finds, and what it finds of each altered answer. They are a small JSON file (15 KB for a 366 MB model), tied to the sessions they were worked out for, so the node works them out once per model and serves them to every writer (`/sync/check/<model>`). A card's check then runs on the card alone, in seconds, and nothing of it waits on the machine's processor.

- **It differs:** the verdict names the way of running, the session, the turn and the first words that don't match, or that a session's bytes differ.
- **It crashes:** each card has a thread of its own, so a lost card ends its own check and no other.
- **It stops responding:** a card that gives no pick for the silence limit while it holds work has failed, named with the step it was on. Its thread can't be stopped, so it is left behind until the program ends. A copy on the processor is slow, never frozen, so it has no silence limit.
- **It takes too long:** every step has a time limit of its own, on a card or the processor, and a card past it fails with the step named. Each step is logged as it starts. Working out the right answers has a limit too, and says how far it has got every half minute.

Before a writer loads a model it works out what the model needs: its whole file in the machine's memory, a turned copy of the weights beside it for each copy that runs on the processor (`pool::machine_memory`, about as much again as the file), and on each card its share of the weights, the buffers a round of rows works in, one full-context session and the logits (`gpu::card_bytes`). A card's free memory comes from its Vulkan driver (`VK_EXT_memory_budget`); a card whose driver doesn't say is let try. A model that doesn't fit is left out with both numbers, and `neuron-node write --list-models` shows each model's needs and whether they fit.

The sessions were not made shorter for big models. They are already short: five sessions of at most 64 positions, about 120 positions in all, each there for one case the engine has to get right (a rewind, a round of seven at an odd place in the context, the whole context, sampling, a one-word question). Their cost on the card is seconds, and the cost on the processor, which the Step path pays one position at a time, is now paid once per model on the node.

## Measured

These were measured on a laptop with an Apple M4 Pro: 14 cores (10 performance and 4 efficiency), 24 GB of memory and about 273 GB/s of memory bandwidth. Each figure is a range over two runs of `--bench`. In the second run, two chain nodes from other work were also running on the same machine and used about two cores, so the low end of each range is the busier machine.

| Model | Read a question of 1,827 tokens | One reply | 4 replies at once | 16 replies at once | The Step path on the same machine |
|---|---|---|---|---|---|
| Qwen3-4B-Instruct-2507 | 18.5–21.0 s (87–99 tokens/s) | 17–20 tokens/s | 50–63 tokens/s | 88–96 tokens/s | 5.4–5.8 positions/s |
| Qwen3-1.7B | 6.9–8.6 s (212–266 tokens/s) | 54–57 tokens/s | 112–134 tokens/s | 176–213 tokens/s | 14.5–14.9 positions/s |
| SmolLM2-1.7B-Instruct | 7.2–9.7 s (189–256 tokens/s) | 31–36 tokens/s | 48–53 tokens/s (some replies ended early) | 125–143 tokens/s | 13.6–13.7 positions/s |
| Qwen3-0.6B | 5.0–6.6 s (276–368 tokens/s) | 99–105 tokens/s | 196 tokens/s | 332–352 tokens/s | 43 positions/s |
| SmolLM2-360M-Instruct | 2.9–4.2 s (439–622 tokens/s) | 121–123 tokens/s | 233–258 tokens/s | 483–496 tokens/s | 64 positions/s |

"At once" is the total for all the replies together. A reply that reaches its end token early stops, so some batches wrote fewer tokens than they asked for.

On the local chain, Qwen3-4B writes about 2.7 positions a second, and the long test (a question of 1,827 tokens, then 12 new ones) took 66,216 transactions and 760 seconds ([apps/chain/README.md](../../../apps/chain/README.md)). The engine does the same work in about 19 to 22 seconds and leaves the same bytes.

Peak memory, which is the turned weights plus the sessions, was 8.6–8.8 GB for Qwen3-4B and 3.9–4.2 GB for the two 1.7B models.

### Where the time goes

With one reply, the engine's speed is set by how fast it can read the weights from memory. One product of 2,560 by 19,456 (Qwen3-4B's feed-forward) takes 0.26 ms with one row, about 195 GB/s of weights, and 3.6 ms with 64 rows (881 billion multiply-adds a second). With every product at that rate, one word of Qwen3-4B would take about 21 ms, or about 48 tokens a second. It takes about 50 ms.

A profile of one long reply (`cargo run --release -p neuron-llm-engine --example decode -- FILE.nllm 300`) shows the cores waiting about half the time. A word makes about 180 short parallel steps, each 50–300 µs. Between them, rayon's worker threads go to sleep and have to be woken. A thread pool that keeps its workers spinning between steps, as llama.cpp does, is the next thing to try. It would change only when each step runs, and the check above would still decide whether it's right.

## Checking an answer in one pass

Writing goes a word at a time, because each word depends on the one before. Once an answer is written, the whole text can go through the model in one pass, the way a question does. [`src/reread.rs`](src/reread.rs) does that. At each place where a word was picked it runs the classifier, with the sampling generator where the writer's stood, and the pick has to be the word in the text. If every pick is, the model writes that answer. It also checks why the answer stopped and the generator's state afterwards. When something differs, it names the first place and what the model does there.

- `Engine::reread` takes any number of conversations, each with all its answers, on the processor or on cards.
- `reread_by_layer` needs no loaded model. The whole text goes through one layer, then the next, so it holds one layer's weights at a time. The model's file can be mapped into memory and read as it's used.

Both report every pick with the hidden state it came from, as `run_picks` does, so the node's work fingerprint can be worked out from them.

Measured with Qwen3-4B on the laptop, with answers of 200 words to questions of 100:

| | Writing | Checking |
|---|---|---|
| One answer, on the processor | 10.5 s | 1.8 s |
| 16 at once, on the processor | 44.0 s | 29.5 s |
| One answer, on the card | 10.2 s | 2.2 s |
| 16 at once, on the card | 40.5 s | 34.5 s |
| One answer, a layer at a time | | 2.1–2.6 s, with 0.55 GB of memory |
| One answer after 1,600 words, a layer at a time | | 18–20 s, with 0.58 GB |

Sixteen at once already share their passes when they are written, so checking them saves little. The model was in the system's file cache for the layer-at-a-time runs.

**The proof.** The check has to say what writing the answer again says. `compare_reread` in [`src/check.rs`](src/check.rs) takes every answer of the check's sessions as it was written, where all must pass with the writer's own picks. Then it alters them: a word, the answer's length, why it ended, its limit, the generator before and after, the sampling and the penalty. For each it writes the answer again, and the two must name the same first difference. [`tests/reread.rs`](tests/reread.rs) adds long answers with a changed word, changed weights, texts that can't be read, and cards. `lane --check` runs the proof on a model of any size, with fewer alterations. Nine deliberate bugs put into the check were all caught.

```bash
packages/model/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --bench    # ends with checking beside writing
cargo run --release --manifest-path packages/model/Cargo.toml -p neuron-llm-engine --example reread -- write FILE.nllm 100 200 answer.txt
/usr/bin/time -l packages/model/target/release/examples/reread check FILE.nllm answer.txt    # time and memory, a layer at a time
```

`neuron-node check-answer` uses it to check one answer of a chain ([apps/chain/README.md](../../../apps/chain/README.md#checking-one-answer)). Nodes that follow a chain don't yet: they write every answer again. The plan is in [docs/checking-answers.md](../../../docs/checking-answers.md).

## On a graphics card

Built with `--features gpu`, the engine runs the layers and the classifier on a graphics card instead, through [wgpu](https://wgpu.rs): Metal on a Mac, Vulkan on Linux. `lane --gpu` uses it, and `Engine::new_gpu` builds it.

The processor still does the work around the layers: it plans the rounds, looks up each word's embedding, applies the repetition penalty, samples, and keeps each session's place. When a run starts, each session's key/value cache is copied to the card in the session's own layout, and when it ends it's copied back. Each round's layers go to the card in one trip, every layer and every step:

| Kernel ([`src/gpu`](src/gpu)) | What it does |
|---|---|
| `rows.wgsl` | the norm and the rounding to 8 bits, a row at a time |
| `gemm.wgsl` | the int8 products |
| `qkv.wgsl` | q, k and v back from the product: Qwen's per-head norms, then RoPE |
| `kvw.wgsl` | each word's keys and values into its session's cache |
| `attn.wgsl` | attention over the session's cache |
| `silu.wgsl` | the feed-forward's middle, rounded to 8 bits |
| `addres.wgsl` | the residual adds |
| `logits.wgsl` | the classifier's outputs back to logits |
| `zero.wgsl` | clears a product's outputs when its slices add up |
| `prelude.wgsl` | the integer helpers of `fixed.rs`, line for line, in every kernel |

The kernels are the core's integer maths written again for the card. They use whole numbers only, 32 and 64 bits wide, so the card must have 64-bit integers in its shaders. Apple's M-series chips have them, and so do NVIDIA cards under Vulkan.

The bytes come out the same for the reason given above. The card splits a product over many threads, and when a round has few rows it also cuts the inputs into slices whose sums are added together. Attention's sums are split over threads too. Whole numbers that can't overflow add up to the same total in any order, and everywhere the core rounds, the kernels round the same way.

### The proof on the card

It's the same check. `lane --gpu --check` passes on all seven converted models. Built with `--features gpu`, `cargo test --release -p neuron-llm-engine --features gpu` runs the four ways on the card as well as on the processor: for stories260K and stories15M, and for the models in `NEURON_LANE_MODELS`. On a machine with no card it uses, the GPU half is skipped. With all five bigger models named, every check passed on both.

Two of the check's sessions have contexts of odd lengths (63 and 15 positions), so the rows of their caches don't start on whole words. The attention kernel reads those another way, and the check covers both.

These deliberate bugs, each a one-line change, were caught:

- one added to attention's total;
- a key's sum nudged at one position;
- the second word left out when the attention kernel reads a key across two words.

Limits:

- sessions of up to 2,048 positions, because the attention kernel keeps a session's scores in the card's fast shared memory;
- heads of up to 128 values, in multiples of four;
- all of a run's caches in one buffer the card can bind (4 GB on the laptop).

### Measured on the card

These were measured on the same laptop, on the M4 Pro's built-in graphics, which share the laptop's memory: one run of `lane --gpu --bench` per model, two for Qwen3-4B.

| Model | Read a question of 1,827 tokens | One reply | 4 replies at once | 16 replies at once |
|---|---|---|---|---|
| Qwen3-4B-Instruct-2507 | 15.6–16.2 s (113–117 tokens/s) | 22.4–22.6 tokens/s | 58.1–58.5 tokens/s | 87.4–87.5 tokens/s |
| Qwen3-1.7B | 6.2 s (297 tokens/s) | 35 tokens/s | 99 tokens/s | 170 tokens/s |
| SmolLM2-1.7B-Instruct | 6.4 s (285 tokens/s) | 52 tokens/s | 70 tokens/s (some replies ended early) | 142 tokens/s |
| Qwen3-0.6B | 3.0 s (602 tokens/s) | 45 tokens/s | 132 tokens/s | 264 tokens/s |
| SmolLM2-360M-Instruct | 2.1 s (885 tokens/s) | 62 tokens/s | 149 tokens/s | 260 tokens/s |

Against the processor (the table above), reading a long question is faster on the card for every model. For Qwen3-4B it's 15.6–16.2 seconds against 18.5–21.0. Writing one reply is faster on the card for Qwen3-4B (22.4–22.6 tokens a second against 17–20) and SmolLM2-1.7B (52 against 31–36). Sixteen replies of Qwen3-4B at once run at about the same speed on both (87 against 88–96). The three other models write more slowly on the card, alone and together.

Every word a reply writes is one trip to the card: the round's layers, then the classifier, and the results back. On stories260K, whose sums are tiny, a word takes about 1.2 ms on the card against 0.09 ms on the processor, so that is nearly all the cost of the trip. The smaller a model, the more of each word the trip is. Fewer and larger kernels would cut it. For example, the residual adds could be merged into the norms after them, and the cache writer into the q/k/v kernel.

Peak memory for Qwen3-4B was 13.1 GB. Of that, 4.0 GB is the model file and 4.0 GB the weights on the card.

## On several cards

[`src/pool.rs`](src/pool.rs) puts a full copy of the model on each card and shares the sessions out. A free card takes the next few, the longest first, so a faster card takes more of them and cards of different makes can work side by side. It doesn't matter which card a session runs on, because every copy leaves the same bytes.

Each card has two threads of its own. With one shared set of threads, a machine with more cards than processor threads would leave some of them idle, since each run holds a thread while it waits for its card.

**When a card fails.** The pool stops using that card, records why (`Pool::lost`), and runs its sessions again on another from where they started. Words already reported aren't reported twice. If the second card's words differ from them, the run is an error, because the first card was writing wrong words before it failed. A copy on the processor that panics is a bug and would panic again, so its panic is passed on and no other copy takes the work.

**Reading beside writing.** `Pool::reread` reads finished answers in one pass ("Checking an answer in one pass" above) on whichever copy is free, while the others write. A card that fails in the middle hands the reading to another the same way. The node uses it to read again what other machines wrote ([`apps/chain/README.md`](../../../apps/chain/README.md#answers-written-on-other-machines)).

**A model split over cards.** `Engine::new_split` gives each card a stretch of the layers, with those layers' caches, for a model too big for one card. Each card hands the next one the layers' output, which for Qwen3-4B is 10 KB a word. The cards take turns, so splitting a model makes room for it and doesn't speed it up.

The tests ([`tests/pool.rs`](tests/pool.rs)) hold every copy to the Step path on its own, then the sessions spread over all of them. They also take a card away in the middle of a run, and in the middle of a reading. There is one graphics card in the laptop, so it was opened twice to stand in for two. Qwen3-4B split that way passed the check, read the long question in 15.1 seconds and wrote one reply at 21.4 tokens a second, about the same as on one card. How much faster several real cards are together hasn't been measured.

The node takes the same list of cards as `neuron-llm lane --cards` and runs a batch of requests on each ("Several cards" in [`apps/chain/README.md`](../../../apps/chain/README.md#the-model-lane)).

What isn't built yet:

- cards in several machines;
- two batches passing through a split model at once, so that none of its cards waits.

### Checking a machine's cards

The engine runs on Linux through Vulkan. It has run on this laptop's card only, so an AMD or NVIDIA card has to pass the check first. For Qwen3-4B a card holds 4.0 GB of weights, the conversations' caches (151 MB for a full one of 2,048 words) and some working room, so a card with 8 GB should be enough for the check. On Ubuntu, with the card's driver installed, from the repository:

```bash
sudo apt-get install -y build-essential curl vulkan-tools mesa-vulkan-drivers   # the last is AMD's driver
vulkaninfo --summary                                                            # should list every card
curl -sSf https://sh.rustup.rs | sh -s -- -y && . "$HOME/.cargo/env"
packages/model/scripts/rig-check.sh        # a tiny model: every card proved in a minute or so
packages/model/scripts/rig-check.sh 4b     # Qwen3-4B: an 8 GB download, then every card proved and timed
```

The report is kept in `packages/model/target/rig-report.txt`. The script also checks that the converted model is the same file the laptop runs. `CARDS=0,2` picks cards, and `CARDS=0+1` splits the model over two. `neuron-llm cards` lists them.

On a rented machine, take a whole virtual machine rather than a container, since containers often leave Vulkan out.
