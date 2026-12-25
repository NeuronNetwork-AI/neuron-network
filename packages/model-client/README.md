# model-client

A JavaScript client for `neuron_llm`, the program that runs a language model on Solana and on Neuron Network with every word checkable. It works the same on a local chain and on Solana. The terminal's server, the model's scripts and the tests load it through [index.cjs](index.cjs).

| File | What it holds |
|---|---|
| `chain.cjs` | Starts a throwaway or a kept `neuron-node`, uploads a model, starts sessions and sends Steps |
| `session.cjs` | One chat model's session that grows turn by turn, and which accounts each Step brings |
| `pq.cjs` | Post-quantum keys: making one, registering it and signing with it. `index.cjs` gives it as `pq` |

It reads the built node, the model's tool and the weights from this repository, so it is used from inside the repository. An app that asks the chain's models a question uses [lane-client](../lane-client/README.md) instead.

Tests: `npm run terminal:test` runs `*.test.cjs`, apart from two that run by themselves. `node packages/model-client/pq.test.cjs` needs nothing built, and `node packages/model-client/pq.chain.test.cjs` needs a built `neuron-node`.
