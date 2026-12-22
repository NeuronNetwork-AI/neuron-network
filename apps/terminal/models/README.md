# Models

Which models the chain offers, and how the key that adds models announces one and sends its file.

The page readers see is [apps/site/models](../../site/models). How to add a model is in the [terminal's deploy guide](../../../deploy/terminal/README.md).

## Use it

`apps/terminal/server.cjs` loads only [index.cjs](index.cjs):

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

## Files

| File | Its job |
|---|---|
| `routes.cjs` | Which route does what |
| `modellist.cjs` | Asks the node what is live, and keeps the list for five seconds |
| `models.cjs` | What passes from the key that adds models: its notices and its file |

Run its tests with `node --test 'apps/terminal/models/*.test.cjs'`.

## Must not

- Pass a transaction on unless it is a notice signed by the key the lane's rules name.
- Decide whether a piece of a file is right. The node checks its signature.
- Read `process.env`. What it needs is passed in.
