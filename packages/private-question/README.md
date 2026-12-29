# private-question

Locks a question on the asker's device so that only a chosen group of machines can read it, and locks their answers so that only that device can. **Nothing uses it yet.** Private questions are rolling out, and this is the lock they will use ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). It still needs sealed machines that are proven on Solana (#112) and somebody outside the team to review it.

```ts
const { locked, answerKeys } = await lockQuestion(question, approvedMachines); // on the device
const { question, answerKey } = await openQuestion(locked, machineId, machineKeys); // in a machine
const stream = await AnswerStream.open(answerKey); // write(bytes), finish({ ending, work }), and next() every 250 ms
const answer = new AgreedAnswer(answerKeys, [{ machine, nonce }, { machine, nonce }]); // on the device
```

The device's whole side, from locking to checking, is one call in [ask/](ask/README.md). How it knows which machines are approved is in [registry/](registry/README.md), how two of them answer each question is in [pair/](pair/README.md), how a machine is tested is in [known/](known/README.md), how a conversation is kept in a locked file is in [keep/](keep/README.md), the receipt that proves an answer afterwards is in [receipt/](receipt/README.md), and the tokens that pay for a question without a name are in [tokens/](tokens/README.md), the way there through a forwarder is in [ways/](ways/README.md), and telling an approved page from a changed one is in [page/](page/README.md).

## What each side can count on

- **Only the group reads the question.** It is 20 machines picked at random by the device, or all of them when 8 to 20 hold the model. With fewer than 8 nothing is locked, because #108 needs a pair and three fresh pairs.
- **Every machine of the group reads the same question.** The locked question carries a fingerprint of its key and its locked words together, and each machine's part of the lock is tied to that fingerprint. Without it, an asker could make two honest machines read different questions, and have one of them marked as wrong. A single bad machine of the group, which knows the question's key, could also lock other words for the rest.
- **An answer is from the machine it names.** Each machine's answer key comes out of its own part of the lock, so no other machine of the group can write or read in its place.
- **Sizes say little.** A question is sent as 16 KB, 64 KB, 256 KB or 1 MB, and a longer one is refused. Every piece of an answer is 272 bytes, and there are 40, 160, 640 or 2,560 of them, or a multiple of 2,560.
- **Missing pieces are noticed.** Pieces open only in order, and `closing` stays empty until the machine has said its answer is whole. Several may be handed to the reader at once: it takes them one after the other.
- **The device sees the exact bytes a machine wrote,** so two answers that only look the same are told apart.
- **One bad key stops nobody.** A machine whose key can't be used is passed over. A list that names one machine or one key twice is refused, because it could supply both halves of a pair.

What it leaves to the caller: sending a piece every 250 ms whether or not there are new words, refusing a request id seen before, and storing `answerKeys` encrypted.

## The format

| Part | What it is |
|---|---|
| `suite` | `MLKEM768-X25519/HKDF-SHA256/AES-256-GCM`: HPKE (RFC 9180) with the numbers `0x647a`, `0x0001`, `0x0002`. A machine refuses any other name |
| `openings` | For each machine, its id, the 1,120-byte key exchange, and the question's key locked with HPKE in base mode, with `info` set to `neuron-private-question-v1` and the fingerprint as the additional data |
| `fingerprint` | HKDF-SHA256 of the question's key, with the SHA-256 of `body` as the salt and `neuron-private-question-v1 fingerprint` as `info` |
| `body` | AES-256-GCM with a nonce of zeros, under HKDF-SHA256 of the question's key, no salt, `info` `neuron-private-question-v1 body`. Inside: a 4-byte big-endian length, the question as JSON, then zeros. Its text is well-formed Unicode: half an emoji becomes `U+FFFD` on the device, and a machine refuses one |

A machine's answer key is HPKE's export for `neuron-private-answer-v1`, 32 bytes. For each answer the machine draws a new 32-byte nonce, and locks the pieces with AES-256-GCM under HKDF-SHA256 of the answer key, with that nonce as the salt and `neuron-private-answer-v1 stream` as `info`. The nonce of a piece is its number, from 0, as 12 big-endian bytes. A piece holds a byte for its kind, a byte for the length, and up to 254 bytes. Kind 0 is words. Kinds 1, 2 and 3 end the answer (stopped, finished, longest) and hold the 32-byte work fingerprint. Only empty pieces can follow.

A new nonce for each answer matters: a machine asked twice would otherwise lock two different pieces under the same key and number, and both could then be read.

## What the research found, 2026-12-29

- **The hybrid key exchange.** MLKEM768-X25519, also called X-Wing, is the one to name. It has a fixed number in the HPKE working group's draft ([draft-ietf-hpke-pq-05](https://datatracker.ietf.org/doc/draft-ietf-hpke-pq/)). Neither that draft nor [X-Wing's](https://datatracker.ietf.org/doc/draft-connolly-cfrg-xwing-kem/) is a finished standard, so the name in `suite` may have to change. The number and the exchange agree with version 05 of the first: a test opens the worked example in its appendix A.5.
- **Libraries.** [`hpke`](https://github.com/panva/hpke) in TypeScript, with `@noble/post-quantum`, and the [`hpke`](https://crates.io/crates/hpke) crate in Rust. `@noble/post-quantum` says it was not independently audited, and so does the `x-wing` crate behind the Rust one. We found no audited library for this exchange in a browser, which the ticket asked for.
- **They agree.** The [machine's own program](../model/private-machine/README.md) uses the Rust crate. A test there opens a question locked here, and [the server's](../../apps/api/private-questions/README.md) `tests/real-machines.test.ts` asks two of those programs through the real server.
- **In a browser.** In Chrome on an Apple laptop, locking a question for 20 machines took 11 ms. It was 54 KB to send, and the device's side adds 26 KB to a page, compressed.

## What was decided, 2026-12-29

Where this differs from the ticket:

- **No separate reply key.** The ticket has the device make a second key pair for the answer. The export above does the same job with 2.3 KB less to send, and also proves which machine wrote. If a machine's key leaked later, recorded answers could be read. So could the questions, with either design, and a question with its seed is enough to work its answer out again.
- **AES-256-GCM rather than ChaCha20-Poly1305,** because browsers have it built in, so the words themselves never pass through a JavaScript cipher.
- **A fingerprint of the question,** which the ticket didn't have.

The rest of the first version:

- **The sizes stay as they are.** The smallest question is 16 KB because the group's openings alone are about 32 KB, so a smaller size would save little and show more. A short answer takes 10 seconds to send at its steady pace, which is the price of not showing its length.
- **Eight machines at least, and 20 at most,** as the ticket has it.
- **Libraries without an audit are fine to build and test with, and not for a real person's question.** No private question is opened to anyone until both of these are done:
  1. Somebody outside the team has reviewed this folder, and the libraries' key exchange with it.
  2. The draft standards are compared again with the library in use. If the name or the number changed, `suite` changes with them.

Left to the tickets they belong to: how a Solana request names its public result (#127), and how a saved conversation is locked (#107).

## Tests

`node --test 'packages/private-question/tests/*.test.ts'`, also part of `npm run api:test`.
