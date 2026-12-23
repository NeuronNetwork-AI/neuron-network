# model-client

A TypeScript client for `neuron_llm`, the language model's program. It works the same on a local chain and on Solana. The terminal's server, the model's scripts and the tests load it through [index.ts](index.ts).

| File | What it holds |
|---|---|
| `chain.ts` | Starts a throwaway or a kept `neuron-node`, uploads a model, starts sessions and sends Steps |
| `session.ts` | One chat model's session that grows turn by turn, and which accounts each Step brings |
| `pq.ts` | Post-quantum keys: making one, registering it and signing with it. `index.ts` gives it as `pq` |

It reads the built node, the model's tool and the weights from this repository, so it can't be installed on its own. An app that asks the chain's models a question uses [lane-client](../lane-client/README.md) instead.

Tests: `npm run api:test` runs `tests/*.test.ts`, apart from two that run by themselves. `node packages/model-client/tests/pq.test.ts` needs nothing built, and `node packages/model-client/tests/pq.chain.test.ts` needs a built `neuron-node`.
