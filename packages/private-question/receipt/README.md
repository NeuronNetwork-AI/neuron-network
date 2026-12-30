# Receipts for private answers

A receipt lets somebody who asked privately prove later what a model told them ([#109](https://github.com/NeuronNetwork-AI/neuron-network/issues/109)). Whoever they give it to can check it without seeing a word. **No block carries receipts yet,** so a saved one has `block: null` and `checkReceipt` says `no-block-yet`. [A page](../../../apps/web/README.md#private-questions) saves them and checks the signatures. This is the format and its checks, built with the [lock](../README.md) and the [pair of machines](../pair/README.md) they belong to.

```ts
const receipt = { ...(await fingerprintsOf(asked, answer)), model, machines: pairOf(one, other), at };
const leaf = await leafOf(await statementOf(receipt)); // both machines get the same 32 bytes, and sign them
const { root, places } = await makeBundle(leaves); // one per block, always 64 leaves
await checkSignatures(kept); // did the two machines it names sign it? Anybody can make two keys, so this alone proves little
await checkReceipt(kept, bundleOnChain, registry); // "good", or what is wrong
await checkShown(shown); // are these the question and the answer the receipt is about?
```

## What each side can count on

- **The chain shows nothing.** A block will carry one bundle's root, 32 bytes, whether nobody asked or 64 people did. Empty places hold random bytes, which look like any leaf.
- **A receipt's place says nothing either.** Leaves are shuffled among the random ones. If real ones came first, a person's own place would show how many others had asked.
- **Whoever builds the bundle can't make up or change a receipt.** It handles leaves. A receipt needs the signatures of two different machines over its leaf. It can leave one out, and then the person's own check says so.
- **It can't tell which Solana request an answer was for.** The commitment in a Solana request is public. The receipt therefore holds the request's id under the person's salt, in a form of its own. If it held the public one, the relay could try each request in turn until one fitted.
- **Guessing doesn't work.** Every fingerprint is keyed with the person's 32-byte salt, so a short answer such as "yes" can't be found by trying words.
- **A machine that was approved then counts now.** The check looks at the registry as it was when the answer was written. An entry that has ended since is still good.
- **A leaked old key can't write old receipts.** The receipt's time has to be within an hour before its block, so nobody can date one back to when a machine was still approved.

Showing the question and the answer shows every earlier turn of the conversation too, and can't be taken back. Whatever page offers it has to say so first.

## Run a shown answer again

Whoever is given the file can run the same model on the same question and see whether it gives the same answer. It needs the model's file and the [machine's program](../../model/private-machine/README.md):

```bash
neuron-private-machine check SHOWN.json MODEL.nllm --chat FOLDER
```

| It says | Exit code | What it means |
|---|---|---|
| The same | 0 | The model gives this answer, word for word and with the same work, and both machines in the receipt signed it |
| Not signed | 1 | The question, the answer or the receipt was changed, or these two machines never signed it |
| Different | 1 | Both machines signed an answer the model doesn't give. The model's own answer is printed. The file is evidence against both |
| Something else | 2 | It couldn't be checked: another model, a damaged file, or an answer that was stopped early |

It doesn't look at the list of approved machines or at Solana. `checkReceipt` does that.

## The format

Every hash is SHA-256. Every one begins with `neuron-private-receipt-v1 ` and the word in the first column.

| Word | Over | What it is |
|---|---|---|
| `question` | HMAC under the salt, of the question's bytes as they were locked | Covers the conversation, the seed, the sampling settings and the model |
| `request` | HMAC under the salt, of the 32-byte request id | Ties the receipt to one request |
| `answer` | HMAC under the salt, of a byte for how it ended (0 stopped, 1 finished, 2 longest), the 32-byte work fingerprint, then the words as UTF-8 | What the machines wrote |
| `rest` | `request`, the model, the two machines' keys with the lower one before the other, the time in seconds as 8 little-endian bytes | Everything the relay isn't told |
| `leaf` | `question`, `answer`, `rest` | What goes into the bundle |
| `signature` | Not hashed: the word, then the leaf, signed with Ed25519 | Each machine's signature |

A bundle is a tree of 64 leaves in the shape of the chain's other trees: a node is the hash of the byte 1, the left side and the right side.

The relay is told three values: `question`, `answer` and `rest`. It can work out the leaf, check both signatures and see whether two machines agree. If they don't, those same values show anyone that the two answered the same question differently, and nothing more.

## What the research found, 2026-12-29

- **The nearest standard doesn't fit.** [Attested Inference Receipts](https://datatracker.ietf.org/doc/draft-tsyrulnikov-rats-attested-inference-receipt/) is an unfinished draft for one machine that signs alone. It warns that its plain hashes let short questions be guessed. We need two signers and a salt.
- **SHA-256 stays,** because the chain's trees and Solana use it. It makes a zero-knowledge proof about a receipt slower than a hash made for such proofs would. How slow is for #128 to measure.
- **Ed25519 isn't safe from a future quantum computer.** That matters less here than for the lock: a forged receipt would also need a place in an old block's bundle.

Where this differs from the ticket:

- **No software measurement in the receipt.** Each machine would sign its partner's, which it can't know for itself. The registry keeps that history, and the check reads it there.
- **The signatures aren't inside the leaf.** Without them both machines work out the same leaf, so one comparison covers the question, the answer, the model, the pair and the time. A made-up leaf is still worth nothing, because no signatures go with it.
- **The question is hashed as it was sent,** not as word pieces. The person's own device can then check it at once. Whoever runs it again cuts it into word pieces with the model's own rules, which are part of its file.
- **One bundle of 64 for each block.** An idle chain makes a block every 2 seconds, so that is at least 32 private answers a second. More wait for the next block, for up to an hour.

## Still to do in #109

- Blocks that carry a bundle's root (a change to the chain), and proving a block from Solana (#128). A waiting receipt must never make a block come sooner, or the pace of the blocks would show when somebody asks.
- Running a shown question again from `neuron-node`, which has only public answers in `check-answer` today, and by nodes that follow.
- The rest of the page's check: the approved machines and the bundle, once both are on a chain. Storing the file encrypted, and the proof a Solana program gets.
- Records of answers proven wrong (#137) and deposits (#138).
