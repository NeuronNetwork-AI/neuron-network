# lane-client

Lets an app ask Neuron Network's models a question from its own wallet and read the answer from the chain itself, through its RPC, with nothing else in between. Every answer it reads is one the chain recorded and anyone can check.

How to use it is on the [docs page](../../apps/site/docs/ask-a-model.html), whose example ([first-question.cjs](examples/first-question.cjs)) a test runs against a local chain. It works with the test network, and is installed from this folder by its path.

## What may surprise you

- **Install it by its path** with `npm install /path/to/packages/lane-client`, which links to this folder. A copy doesn't run: Node.js refuses TypeScript inside `node_modules`, so `npm pack` and `npm install --install-links` both give a package that fails with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`.
- **An app chooses how carefully its answers are checked**, with `new NeuronLane({ rpc, wallet, level })`. At `0`, a secret share of them is checked again before a block holds them. At `1`, every one is checked on another card when there is one ([the details](../../apps/chain/README.md#levels-how-many-times-an-apps-answers-are-checked)). Every conversation the app opens carries the level, and one without a level counts as level 1.
- **A chain takes a level from a set slot on.** Before it, asking with a level fails with `level-not-yet`.
- The live server uses `lane.ts` from here too, for the story and readers' conversations.

## Tests

`node --test packages/lane-client/tests/*.test.ts`. The ones that need a chain (`chain.test.ts` and `lane.test.ts`) are skipped without a built `neuron-node`, the lane program and the weights.
