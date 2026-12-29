# Asking

What runs on the asker's device: it locks the question, leaves it at the site, puts the two answers together as they come in, and checks who signed ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). **No page uses it yet.**

```ts
for await (const step of askPrivately({ way, purse, question, approved, signal })) {
  // { step: "waiting", ahead }            how many questions are before this one
  // { step: "words", text }               more of the answer, once both machines wrote it
  // { step: "starts-over" }               clear what was shown: other machines begin again
  // { step: "answered", receipt, ... }    the whole answer, with what proves it
  // { step: "not-proven", why }           don't trust what was shown
  // { step: "no-answer", why }
}
```

`approved` is what [`approvedFor`](../registry/README.md) gives. `way` is how it reaches the site: [through a forwarder](../ways/README.md) picked for this question, or `straightTo(site)` in a trial. `purse` is one `new Purse(straightTo(site))` for the whole visit. It holds the [tokens](../tokens/README.md) that pay, and gets new ones when it runs out. Call `purse.fill(signal)` when the page opens. To stop, abort `signal` or leave the loop. Everything else that goes wrong is thrown, with a message a person can read.

## What a page has to know

- **Words that were shown aren't checked until `answered`.** They are what both machines wrote, so one machine can't slip in a word. That the two are the approved ones who signed is known only at the end.
- **`answered` holds all that a kept receipt needs,** except its place on Solana (#109).
- **The site is asked once a second,** and answers when it has something. So words come in steps of about a second, and the page can smooth them out.
- **The same locked question is asked again, up to three times in all,** if the site restarts, or if a machine sends pieces that don't open or other words than it signed. Each time it gets a new key, so what was left of the first try can't come back. The site can't see such a machine, and the device can't prove it to the site without showing the answer. So the machine gets no mark for it, and two others are likely picked next time. The site learns nothing new from it.
- **When it ends, however it ends, the site is told to forget the question.** If the device disappears before that, the site drops it after an hour.
- No cookie and no address of the page goes with a request. Through a forwarder, the site doesn't see where it comes from either.
- With the list of machines and the receipt check, it adds 71 KB to a page, compressed. The code here checks what it is sent with `zod/mini`, because the full `zod` would add 84 KB more.

## Tests

`tests/ask-privately.test.ts` asks a stand-in site. `apps/api/private-questions/tests/real-machines.test.ts` asks the real server, with two real machine programs behind it.
