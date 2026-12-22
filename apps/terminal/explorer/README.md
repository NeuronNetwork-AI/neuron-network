# Explorer

The read-only window on the chain, which the explorer and anyone else can look through.

The page readers see is [apps/site/explorer](../../site/explorer). How the window is set up is in the [terminal's deploy guide](../../../deploy/terminal/README.md).

## Use it

`apps/terminal/server.cjs` loads only [index.cjs](index.cjs):

```js
const explorer = explorerRoutes({ allowed, chain: { url, node, info }, notices });
if (explorer.takes(req.method, url)) return explorer.answer(req, res, url);
```

`notices` is `{ methods, send }` where models can be added, and `null` where they can't. What a notice is belongs to [models](../models/README.md). `explorer.stats()` is what `/feed/health` says about the answers kept.

## Routes

| Route | What it does |
|---|---|
| `POST /rpc` | Answers up to 25 lookups at a time |
| `/rpc/info`, any method | The program, the model and each character's session |

## Files

| File | Its job |
|---|---|
| `routes.cjs` | Which route does what |
| `window.cjs` | Which calls pass, what they cost, and asking the node |
| `reads.cjs` | Remembers answers, and reads the explorer's first page ahead |

When the calls in `apps/site/explorer/explorer.js` change, change `OVERVIEW` in `reads.cjs` with them. A test compares the two.

Run its tests with `node --test 'apps/terminal/explorer/*.test.cjs'`.

## Must not

- Let a call write to the chain. The one exception is what `notices` sends.
- Keep an error, or keep anything once the node has restarted.
- Read `process.env`. What it needs is passed in.
