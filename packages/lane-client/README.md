# lane-client

Lets an app ask Neuron Network's models a question from its own wallet and read the answer from the chain itself, through its RPC, with nothing else in between. Every answer it reads is one the chain recorded and anyone can check.

How to use it is on the [docs page](../../apps/site/docs/ask-a-model.html), whose example ([first-question.cjs](examples/first-question.cjs)) a test runs against a local chain. It works with the test network, and is installed from this folder by its path.

## What may surprise you

- **Install it by its path** with `npm install /path/to/packages/lane-client`, which links to this folder. A copy doesn't run: Node.js refuses TypeScript inside `node_modules`, so `npm pack` and `npm install --install-links` both give a package that fails with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`.
- **An app chooses how carefully its answers are checked**, with `new NeuronLane({ rpc, wallet, level })`. At `0`, a secret share of them is checked again before a block holds them. At `1`, every one is checked on another card when there is one ([the details](../../apps/chain/README.md#levels-how-many-times-an-apps-answers-are-checked)). Every conversation the app opens carries the level, and one without a level counts as level 1.
- **A chain takes a level from a set slot on.** Before it, asking with a level fails with `level-not-yet`.
- The live server uses `lane.ts` from here too, for the story and readers' conversations.

## Asking privately

**Not open yet.** Private questions are still rolling out, no site takes them, and the list of approved machines isn't on Solana yet ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). This part of the kit is built and tested, so it isn't on the docs page.

```ts
import { PrivateLane } from "@neuron-network/lane/private";

const lane = new PrivateLane({ site, forwarders, solana, program, rules });
const conversation = await lane.open(model, { system: "Answer in one sentence.", maxNew: 128 });
const { text, proof } = await conversation.ask("What is this rash?", {
  onText: (words) => show(words), // written by both machines, not checked yet
  onStartOver: () => clear(), // other machines begin again
  signal, // abort it to stop
});
await conversation.ask("And if it spreads?"); // carries the whole conversation, locked again
conversation.end(); // forgets it on this device
```

- **The app needs no wallet, and no tokenizer.** The question is locked on the device as text, and the machines turn it into tokens.
- **Don't use words from `onText` as the answer.** Use what `ask` returns. Only then have both machines signed, and been found on the approved list.
- **`forwarders`** are at least two, at different addresses and not the site's own. The kit picks one for each question. It can't tell whether two addresses belong to one company, so that is for whoever sets them.
- **`solana`** is at least two services that read Solana. Nothing is sent unless two show the same list.
- **`rules`** say which software, places and models the app accepts. They are handed in until they can be read from Solana (#140).
- **`proof`** is what [saving and checking an answer](../private-question/receipt/README.md) needs.
- Errors are `LaneError`, as in the rest of the kit. New codes: `no-machines`, `list-unsure`, `site-unreachable` and `not-proven`.

An app that shows our private page instead reads it through the kit, which checks it before anybody types:

```ts
const { html, policy } = await readPrivatePage({ site, rules, version });
```

Show that `html`, with `policy` as its `Content-Security-Policy` header, and the browser runs only the approved scripts. A page that was changed, was removed, or isn't in the version the app is on fails with `page-not-approved`. [What the check covers](../private-question/page/README.md).

It uses code from [private-question](../private-question/README.md) next to it, so run `npm ci` in this repository first. The live server never loads this part.

## Tests

`node --test packages/lane-client/tests/*.test.ts`. The ones that need a chain (`chain.test.ts` and `lane.test.ts`) are skipped without a built `neuron-node`, the lane program and the weights. `private.test.ts` tests the private part with stand-ins. `apps/api/private-questions/tests/real-machines.test.ts` asks three questions through it, with two real machine programs.
