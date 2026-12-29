# The machine's side of a private question

One program that answers private questions on a sealed machine. It opens the question, runs the model on it, sends the answer back locked in equal pieces, and signs what it wrote. Only the asker's device can read either one ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). **Nothing uses it yet.** Private questions are rolling out. It runs on an ordinary computer today, which means whoever owns that computer could still read the memory. The sealed hardware and its proof are in #112.

```bash
cargo build --release --manifest-path packages/model/Cargo.toml -p neuron-private-machine      # --features gpu for a card
packages/model/target/release/neuron-private-machine MODEL.nllm --chat FOLDER --place 0
```

`--chat` is the folder with the model's `tokenizer.json`, needed for conversations. `--place` is the processor, a card, or two cards that share the model (`0+1`).

The lock, the pieces and the receipt are described where the device's side is: [the lock](../../private-question/README.md), [two machines](../../private-question/pair/README.md) and [the receipt](../../private-question/receipt/README.md).

## How it is driven

The program has no network of its own. Whatever runs it writes one JSON order on each line and reads one JSON line back for each thing that happens. Nothing it says holds a word of the question, a word of the answer, or the reason a question was refused.

| Order | What comes back |
|---|---|
| | `ready` at the start: the machine's id, its lock key, and its model |
| `answer`, with the locked question as unread text | `started` with a nonce, then a `piece` every 250 ms, then `written`. Or `refused` |
| `sign`, with the two machines and the time | `signed` with the statement and the signature, or `not-signed` with why |
| `stop` | the answer ends early |

## What it can count on, and what it refuses

- **The keys are made at the start and stay in memory.** Nobody hands it a key, and a restart makes new ones.
- **The model's name is the SHA-256 of its file,** worked out from the bytes it loaded. A question for any other model is refused.
- **The pace says nothing.** Pieces are equal and leave on the clock, whether or not there are new words. A long question can take minutes to read, and pieces leave during that too. If the model gets stuck, with no pass through its layers for 30 seconds, the machine goes quiet and the relay replaces it.
- **A person can't write the model's own marks.** Text such as `<|im_start|>` in a message is read as plain letters, so a message can't pose as the system or the model.
- **A long conversation is cut at the old end.** If it doesn't fit with room for the answer, the oldest questions and answers are left out, in pairs. The room is the longest answer the asker allows, or half of what the model holds if that is less. The system's words and the newest question stay. Two machines leave out the same turns, so they still write the same answer, and whoever checks a shown question later can work out what was read.
- **It signs only what it finished,** only for a pair it is in, only with a partner the question was locked for, and only within 60 seconds of its own clock. It remembers its last 256 finished answers.
- **A stranger's question can't stop it.** The host passes the locked question on as text it doesn't read, and one that makes no sense is refused. A broken order from the host itself, or one over 2 MB, ends the program.

The model runs on the [engine](../engine/README.md), so two different machines write the same bytes. On 2026-12-29 an Apple M5 and an NVIDIA RTX 3060 Ti answered the same private conversation with SmolLM2-360M, and their answers and receipts matched.

## Check a shown answer

`neuron-private-machine check SHOWN.json MODEL.nllm --chat FOLDER` runs a private question somebody chose to show, and says whether the model gives the answer in its receipt ([how to read it](../../private-question/receipt/README.md#run-a-shown-answer-again)). It is in this program because the two have to read a conversation the same way. It needs no sealed hardware.

## Tests

`npm run model:test` runs them, after `npm run model:fetch`. Without the small models, the ones that start the program are skipped.

- `tests/exchange.rs` opens a question that the TypeScript device locked, and works out the same receipt.
- `tests/serving/` drives the whole program, with a device written in Rust.
- `apps/api/private-questions/tests/real-machines.test.ts` starts two of these programs and asks them through the real server, from the device's own code. It is part of `npm run api:test`, and is skipped until the program is built.

## Still to do

- Proof of the hardware and the software it runs (#112), and running on sealed machines (#118).
- Changing the lock key every day. Today only a restart changes it.
- More than one question at a time. The engine can share its passes between conversations, and this program doesn't use that yet.
- A receipt for an answer the person stopped.
