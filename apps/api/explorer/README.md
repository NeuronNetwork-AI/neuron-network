# Explorer

The read-only window on the chain, which the explorer and anyone else can look through.

The page readers see is [apps/site/explorer](../../site/explorer). How the window is set up is in the [terminal's deploy guide](../deploy/README.md).

## Use it

`apps/api/server.cjs` loads only [index.ts](index.ts):

```js
const explorer = openExplorer({ url, node, info });
const features = everyFeature({ allowed, explorer: { explorer, notices }, picks });
```

`notices` is `{ methods, send }` where models can be added, and `null` where they can't. What a notice is belongs to [models](../models/README.md). `openExplorer` starts reading the explorer's first page ahead at once, and `explorer.stats()` is what `/feed/health` says about the answers kept.

## Routes

| Route | What it does | Types |
|---|---|---|
| `POST /rpc` | Answers up to 25 lookups at a time, in 64 KB | `RpcPosted`, `RpcAnswers` |
| `/rpc/info`, any method | The program, the model and each character's session. Free | `ChainInfo` |

A refused call costs 1, like a lookup. One answered from memory costs a fifth, and a notice costs 10. `OPTIONS /rpc` is answered in `apps/api/server.cjs`, with the other routes that pages post to.

When the calls in `apps/site/explorer/explorer.js` change, change `OVERVIEW` in `overview.ts` with them. A test compares the two.

## Why it is so

- The node answers a read only between two of the model's Steps, so each one waits up to two seconds, and the page's overview makes about 130 of them. That is why they are read ahead and remembered.
- A block, a transaction and the model's accounts, which are locked, can't change, so they are kept until the room runs out. Anything else is kept for a second.
- A node that restarts may go back to its last snapshot and write other blocks under the same numbers, so everything is forgotten.
- An account that pays no rent says so with the largest number there is. JavaScript rounds it up to one that no longer fits, and a Rust client then can't read the account, so it is put back.
- A notice's signature is checked before it is sent on, so it costs more and comes by itself.
- `/rpc/info` takes any method, because it always has. The contract lists it as a GET.
- An answer from memory costs the chain nothing, so it uses less of the allowance.
- `getConversation` and `getLaneModels` answer only on a chain that readers can add models to. `neuron-node write` asks for the models, and `neuron-node check-answer` reads `getAnswerProof` and `getBlockHeaders`.

Run its tests with `node --test 'apps/api/explorer/*.test.*'`.

## Must not

- Let a call write to the chain. The one exception is what `notices` sends.
- Keep an error, or keep anything once the node has restarted.
- Read `process.env`. What it needs is passed in.
