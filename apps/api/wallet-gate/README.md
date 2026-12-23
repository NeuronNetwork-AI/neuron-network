# Wallet gate

Decides which wallets may use the gated models and tools, by the NEURON they hold.

The page readers see is [apps/site/terminal](../../site/terminal). The rule and its settings are in the [terminal's deploy guide](../deploy/README.md#readers-own-terminals).

## Use it

```js
const gate = await openGate({ env, accessFile, mint, priceUrl, priceHost, stateDir, chain, models, log });
const feature = walletGateRoutes({ allowed, holders: gate.holders });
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

| Route | What it does | Calls |
|---|---|---|
| `POST /feed/holder` with `{ wallet }` | Gives the message to sign | 5 |
| `POST /feed/holder` with `{ message, signature }` | Gives a holder a pass, or says what the wallet holds and what it needs | 5 |

While `holders` is `null`, it answers 404 `closed` and costs nothing. Every answer and refusal is in the [contract](../contract/README.md).

## Why it is so

- The balance is checked here, on the server. NEURON is on Solana and the chain can't see balances there, so nothing on the chain enforces the gate.
- Only a wallet's own token accounts count. Tokens in a pool or locked in a contract aren't in the wallet.
- A wallet that meets the minimum in dollars keeps passing while it holds the number of tokens that was worth the minimum that day, whatever the price does later. If it sells below that number, it is judged by the price again.
- It qualifies on the mean price of the last day, so a short spike can't buy a cheap place.
- While Solana can't be reached, an unknown balance isn't a low one: a wallet that was passing keeps its access, and nobody new gets in.
- A balance comes with the block it was read at, and an older block's never replaces a newer one. That is how two providers that disagree are settled.
- A wallet that holds none is answered 200 with `none`, not refused with 403. Many wallets that try will hold none, and a browser writes a 403 into its console as an error.
- Passes are kept by their hash, so the file opens nothing for whoever reads it.

`fixtures/` holds the three files as the server wrote them before this module was TypeScript. The live server has such files, so the tests hold every version to reading them.

## Must not

- Let a wallet in when its balance was never read.
- Print a provider's address or key, or name a wallet in the log.
- Read `process.env`. What it needs is passed in.
