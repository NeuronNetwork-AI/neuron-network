# Access

The wallet gate: decides which wallets may use the gated models and tools, and signs NEURON holders in.

The page readers see is [apps/site/terminal](../../site/terminal). The rule and its settings are in the [terminal's deploy guide](../../../deploy/terminal/README.md).

## Use it

`apps/terminal/server.cjs` loads only [index.cjs](index.cjs):

```js
const gate = await openGate({ env, accessFile, mint, priceUrl, priceHost, stateDir, chain, models, log });
const access = accessRoutes({ allowed, holders: gate.holders });
if (access.takes(req.method, url)) return access.answer(req, res, url);
```

`openGate` gives back:

| Name | What it is |
|---|---|
| `gated(model)` | Whether a model is kept for holders now |
| `access` | What the access file says about a model or a tool |
| `holders` | Signs wallets in and checks their passes, or `null` when nothing can be gated |
| `status()` | The gate's part of `/feed/health` |

A refusal is a `HolderError`, with the `status`, `code` and words to send.

## Routes

| Route | What it does |
|---|---|
| `POST /feed/holder` | Gives a wallet the message to sign, then gives a holder a pass |

## Files

| File | Its job |
|---|---|
| `routes.cjs` | Answers the route |
| `opening.cjs` | Builds the gate from the settings when the server starts |
| `gate.cjs` | Reads the settings and the access file |
| `holders.cjs` | Checks signatures and balances, and keeps passes and locks |
| `watch.cjs` | Tells the gate when a balance changes, from two Solana providers |
| `fake-provider.cjs`, `holders-bench.cjs` | Help the tests |

Run its tests with `node --test 'apps/terminal/access/*.test.cjs'`.

## Must not

- Load another feature's files. Use its `index.cjs`.
- Let a wallet in when its balance was never read.
- Print a provider's address or key.
- Read `process.env`. What it needs is passed in.
