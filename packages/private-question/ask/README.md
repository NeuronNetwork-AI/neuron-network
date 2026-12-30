# Asking

What runs on the asker's device: it locks the question, leaves it at the site, puts the two answers together as they come in, and checks who signed ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). The page is [`/private/`](../../../apps/web/README.md#private-questions), **closed until machines are listed.**

```ts
for await (const step of askPrivately({ way, purse, question, approved, signal })) {
  // { step: "left", slip }                keep this to come back for the answer, before anything is sent
  // { step: "waiting", ahead }            how many questions are before this one
  // { step: "words", text }               more of the answer, once both machines wrote it
  // { step: "starts-over" }               clear what was shown: other machines begin again
  // { step: "answered", receipt, ... }    the whole answer, with what proves it
  // { step: "not-proven", why }           don't trust what was shown
  // { step: "no-answer", why }
}
```

`approved` is what [`approvedFor`](../registry/README.md) gives. `way` is how it reaches the site: [through a forwarder](../ways/README.md) picked for this question, or `straightTo(site)` in a trial. `purse` is one `new Purse(straightTo(site))` for the whole visit. It holds the [tokens](../tokens/README.md) that pay, and gets new ones when it runs out. Call `purse.fill(signal)` when the page opens. To stop, abort `signal` or leave the loop. Everything else that goes wrong is thrown, with a message a person can read.

## A conversation

```ts
const talk = new PrivateConversation({ wayForOneQuestion: () => forwarders.forOneQuestion(), purse, approvedNow, model, sampling, longestAnswer, system });
for await (const step of talk.ask("What is this rash?", signal)) { ... } // the same steps as above
for await (const step of talk.ask("And if it spreads?", signal)) { ... }
talk.end(); // forgets everything
```

- **Every question carries the whole conversation,** locked again with new keys. So any two machines can answer it, and no machine has to remember anything. Each question goes its own way, with its own token, seed and salt.
- **The machine leaves out the oldest questions and answers** when the model can't hold them all. The system's words and the newest question always stay. The machine does it because it has the model's tokenizer, so it knows exactly what fits, and every machine leaves out the same ones. The ticket has the device do it, which would mean guessing, or loading a tokenizer of a few megabytes into the page. The page isn't told what was left out.
- **A question without a proven answer isn't part of the conversation.** Neither is one that was stopped.
- **Only the device has it.** It is kept in memory until `end`, or until the page closes, unless the person [keeps it](../keep/README.md). `said` starts a conversation from one that was kept.
- One question at a time. The next one is refused until the answer to the last is in, or was stopped.
- A longer conversation shows as a larger question: 16 KB, 64 KB, 256 KB or 1 MB. It [costs more tokens](../tokens/README.md) too. Past that the device leaves out the oldest turns itself.

## Coming back for an answer

```ts
const kept = writeSlip(slip); // bytes to keep, locked, until the question is over
for await (const step of talk.comeBack(readSlip(kept), signal)) { ... } // the same steps, from the start of the answer
await forgetQuestion(way, readSlip(kept)); // or drop it, at the site too
```

- **A slip opens the answer.** It holds the question's words, the key to fetch the answer with, and the keys that unlock it. Whoever has it can read both, so it never leaves the device.
- **Coming back asks for nothing new.** The question kept its place and is already paid for. If the site forgot it, the same locked question is asked again, with a new token and a new slip.
- **The talk goes on.** What was said before the question is in the slip, so the next question carries it too.
- **If a machine it was locked for has left the list, the question is locked again** for machines that are on it now, as long as none has begun. It keeps its place, costs no token, and the device gets a new slip. The page shows that other machines are being asked. The list is looked at when the person comes back, not while the page stays open. A machine that only got a new lock key still opens questions locked with its old one for 24 hours, and the site drops a question nobody reads for that long.

## What a page has to know

- **Words that were shown aren't checked until `answered`.** They are what both machines wrote, so one machine can't slip in a word. That the two are the approved ones who signed is known only at the end.
- **`answered` holds all that a kept receipt needs,** except its place on Solana (#109).
- **The site is asked once a second,** and answers when it has something. So words come in steps of about a second, and the page can smooth them out.
- **The same locked question is asked again, up to three times in all,** if the site restarts, or if a machine sends pieces that don't open or other words than it signed. Each time it gets a new key, so what was left of the first try can't come back. The site can't see such a machine, and the device can't prove it to the site without showing the answer. So the machine gets no mark for it, and two others are likely picked next time. The site learns nothing new from it.
- **When it ends, however it ends, the site is told to forget the question.** If the device disappears before that, the site keeps it for a day, so the person can come back.
- No cookie and no address of the page goes with a request. Through a forwarder, the site doesn't see where it comes from either.
- With the list of machines and the receipt check, it adds 71 KB to a page, compressed. The code here checks what it is sent with `zod/mini`, because the full `zod` would add 84 KB more.

## Tests

`tests/ask-privately.test.ts`, `tests/conversation.test.ts` and `tests/coming-back.test.ts` ask a stand-in site. In `apps/api/private-questions/tests/`, `real-machines.test.ts` asks the real server, with two real machine programs behind it.
