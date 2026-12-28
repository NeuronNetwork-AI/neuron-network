# model-client

Drives `neuron_llm`, the program that runs a language model on Solana and on Neuron Network with every word checkable, from TypeScript, and starts a local chain to run it on.

It works the same on a local chain and on Solana. Load it through [index.ts](index.ts). `pq` there makes, registers and signs with post-quantum keys.

It reads the built node, the model's tool and the weights from this repository, so it is used from inside the repository. An app that asks the chain's models a question uses [lane-client](../lane-client/README.md) instead.

## Tests

`npm run api:test` runs them all but two, which run by themselves:

```bash
node packages/model-client/tests/pq.test.ts         # needs nothing built
node packages/model-client/tests/pq.chain.test.ts   # needs a built neuron-node
```
