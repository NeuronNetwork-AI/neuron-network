# Models

Which models the chain offers, and how the key that adds models announces one and sends its file.

The page readers see is [apps/site/models](../../site/models). How to add a model is in the [terminal's deploy guide](../deploy/README.md).

## Use it

`apps/api/server.cjs` loads only [index.ts](index.ts):

```js
const list = openModelList({ offered, addressOf, nodeUrl, lane, filesDir });
const models = modelsRoutes({ allowed, nodeUrl, lane, list });
if (models.takes(req.method, url)) return models.answer(req, res, url);
```

Ask it before [operators](../operators/README.md), which answers every other address under `/sync/`.

## Routes

| Route | What it does |
|---|---|
| `GET /feed/models` | The models live on the chain, with their machines and file sizes |
| `GET /sync/upload/<model>` | How much of an announced model's file the node has |
| `POST /sync/upload/<model>?at=<offset>` | Takes the next piece of it |

A request for the list costs 2 calls, and one for an upload costs 5.

## Why it is so

- The node takes nothing from the public, and `/rpc` only looks things up. The one exception is here, so the key that adds models never has to be on the server.
- `neuron-node model announce` sends a notice: a transaction that announces a model or takes an announcement back. It is passed on only when the key the lane's rules name signed it alone, and it does nothing else. A notice is about 400 bytes, so a text over 1,800 characters isn't one.
- `neuron-node model upload` sends the file in pieces of up to 8 MB. Each is passed on while it arrives, so none is held in memory. The node checks that the same key signed a piece before it reads any of it, in `apps/chain/node/src/upload.rs`.
- The numbers of a notice are those of the lane program, in `apps/chain/sequencer/src/lane.rs`, and the size of a piece is `MAX_PIECE` in `upload.rs`. Change them together.
- The key pays for its notices itself: a fee of 5,000 lamports and 0.0018 SOL of rent each. The story's payer gives it 1 SOL when it holds under 0.1, once at each start.
- A model nobody hosts has 0 machines. `null` means that the node couldn't count them, and the list is still given.
- The list is kept for five seconds. A failure isn't kept.

Run its tests with `node --test 'apps/api/models/*.test.*'`. The one that adds a model to a real node is skipped until the node and the small model are built.

## Must not

- Pass a transaction on unless it is a notice signed by the key the lane's rules name.
- Decide whether a piece of a file is right. The node checks its signature.
- Read `process.env`. What it needs is passed in.
