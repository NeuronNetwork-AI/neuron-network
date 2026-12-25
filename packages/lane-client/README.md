# lane-client

The code an app uses to ask Neuron Network's models a question from its own wallet: list the models, open a conversation, read the words as they are written, get the answer with its conversation and block, and end the conversation. The app reads the answer from the chain itself, through its RPC, with nothing else in between. Every answer it reads is one the chain recorded and anyone can check. It works with the test network, and is installed from this folder by its path.

The way to use it is in the [docs page](../../apps/site/docs/ask-a-model.html), with an example that a test runs against a local chain ([examples/first-question.cjs](examples/first-question.cjs)).

| File | What it holds |
|---|---|
| `client.cjs` | `NeuronLane` and `Conversation`, what an app calls |
| `lane.cjs` | `LaneSession`, `LaneEvents` and the lane's instructions, also used by the Terminal's server |
| `sender.cjs` | Signs with the app's wallet and sends |
| `tokenizer.cjs` | Turns a question into words and an answer back |
| `errors.cjs` | `LaneError` and its codes |

An app chooses how carefully its answers are checked with `new NeuronLane({ rpc, wallet, level })`: `0` has a secret share of them checked again before a block holds them, `1` has every one checked on another card. Every conversation the app opens carries it, and without it a conversation is level 1. A chain takes a level from a set slot on: before it, asking with a level fails with `level-not-yet`. See [docs/checking-answers.md](../../docs/checking-answers.md).

Tests: `node --test packages/lane-client/*.test.cjs`. `chain.test.cjs` and `lane.test.cjs` need a built `neuron-node`, the lane program and the weights, and are skipped without them.
