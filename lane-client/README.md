# lane-client

The code an app uses to ask the test chain's models a question from its own wallet: list the models, open a conversation, read the words as they are written, get the answer with its conversation and block, and end the conversation. Nothing run by Neuron sits between the app and the chain. It is for the test network only and is not published to a package registry.

The way to use it is in the [docs page](../site/docs/ask-a-model.html), with an example that a test runs against a local chain ([examples/first-question.cjs](examples/first-question.cjs)).

| File | What it holds |
|---|---|
| `client.cjs` | `NeuronLane` and `Conversation`, what an app calls |
| `lane.cjs` | `LaneSession`, `LaneEvents` and the lane's instructions, also used by the Terminal's server |
| `sender.cjs` | Signs with the app's wallet and sends |
| `tokenizer.cjs` | Turns a question into words and an answer back |
| `errors.cjs` | `LaneError` and its codes |

Tests: `node --test lane-client/*.test.cjs`. `chain.test.cjs` and `lane.test.cjs` need a built `neuron-node`, the lane program and the weights, and are skipped without them.
