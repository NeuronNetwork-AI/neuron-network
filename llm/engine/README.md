# The model lane's engine

`neuron-llm-engine` writes a model's whole reply in one call, for many sessions at once, on every core of the processor. It is milestone 1 of the model lane ([docs/model-lane.md](../../docs/model-lane.md)). There's no chain change here: this is the engine a node will run the lane with.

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

The tests (`cargo test --release -p neuron-llm-engine`, part of `npm run llm:test`) are:

- the kernel against `Reference`, including the longest row at its extremes;
- the check on stories260K and stories15M (skipped without llm/weights);
- the check on any models named in `NEURON_LANE_MODELS`.

Deliberate bugs put into the engine, each a one-line change, were caught. They were a bit flipped in a key's sum, one position left out of one head's attention, the sampling generator nudged at one position, a changed `min_p` at one position, and a large change to one feed-forward value. A one-bit change to a feed-forward value wasn't, because rounding to 8 bits erased it and the session came out the same.

For a converted model of any size:

```bash
cargo build --release --manifest-path llm/Cargo.toml -p neuron-llm
llm/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --check    # the proof, at that size
llm/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --bench    # speeds
llm/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --hf qwen3-4b-instruct-2507 --ask "What is the capital of Australia?|Write a haiku about Solana."
```

`npm run llm:lane-check` runs `--check` on every converted model in llm/weights.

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

On the local chain, Qwen3-4B writes about 2.7 positions a second, and the long test (a question of 1,827 tokens, then 12 new ones) took 66,216 transactions and 760 seconds ([rollup/README.md](../../rollup/README.md)). The engine does the same work in about 19 to 22 seconds and leaves the same bytes.

Peak memory, which is the turned weights plus the sessions, was 8.6–8.8 GB for Qwen3-4B and 3.9–4.2 GB for the two 1.7B models.

### Where the time goes

With one reply, the engine's speed is set by how fast it can read the weights from memory. One product of 2,560 by 19,456 (Qwen3-4B's feed-forward) takes 0.26 ms with one row, about 195 GB/s of weights, and 3.6 ms with 64 rows (881 billion multiply-adds a second). With every product at that rate, one word of Qwen3-4B would take about 21 ms, or about 48 tokens a second. It takes about 50 ms.

A profile of one long reply (`cargo run --release -p neuron-llm-engine --example decode -- FILE.nllm 300`) shows the cores waiting about half the time. A word makes about 180 short parallel steps, each 50–300 µs. Between them, rayon's worker threads go to sleep and have to be woken. A thread pool that keeps its workers spinning between steps, as llama.cpp does, is the next thing to try. It would change only when each step runs, and the check above would still decide whether it's right.
