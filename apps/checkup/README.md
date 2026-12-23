# Wallet check-up

A page where anyone pastes a Solana address and sees two things: fake addresses made to look
like ones the wallet really pays (address poisoning), and permissions that let someone else
move its tokens. Open approvals can be removed with one transaction the wallet signs. Nothing
to install, and no wallet needed just to look.

| Part | What it does |
|---|---|
| [apps/site/checkup/index.html](../site/checkup/index.html), [checkup.js](../site/checkup/checkup.js) | The page at `/checkup/` |
| [apps/site/checkup/detect.js](../site/checkup/detect.js) | What counts: transfers, dust, lookalikes, poisoning attempts and losses, open approvals and close rights, handovers in the history. Shared by the page, the server, the tests and the measurements ([packages/model/judge/transfers/poisoning.cjs](../../packages/model/judge/transfers/poisoning.cjs)) |
| [apps/site/checkup/fix.js](../site/checkup/fix.js) | The one transaction the page asks a wallet to sign: the token program's Revoke on the wallet's own token accounts, written out byte by byte, and a reader that refuses anything else |
| [server.ts](server.ts) | Reads an address on mainnet through Helius and answers the page. Only reads; never sees a key or a signature |
| [site-scripts.d.ts](site-scripts.d.ts) | The types of `detect.js` and `fix.js`, which the page's side keeps as JavaScript |
| [tests/](tests) | The tests (`npm run checkup:test`) |
| [make-fixtures.ts](make-fixtures.ts), [tests/fixtures/](tests/fixtures) | Real wallets from mainnet with every address, signature and time swapped for made-up ones, the lookalikes kept |

## What it finds

- **Fake addresses.** An address that sent the wallet dust (at most 0.0001 SOL, zero of any
  token, at most a cent of USDC or USDT) in a transaction the wallet didn't sign, and whose
  first four characters, last four, or both match an address the wallet really paid or was paid
  by. Wallets show an address as those characters, and the on-chain check uses the same rule
  (`programs/neuron_check/src/marks.rs`).
- **Losses.** A payment the wallet signed to such a lookalike.
- **Open approvals.** A token account with a delegate other than the wallet, on either token
  program. An approval above half the largest possible amount counts as one for any amount
  (a drainer's, partly used). One on an empty account still matters: whatever arrives can be
  taken.
- **Close rights.** A token account someone else can close. On wrapped SOL that takes the SOL.
  Only the holder of the right can give it up, so the page explains rather than fixes.
- **Handovers.** Token accounts the wallet made someone else the owner of, and a wallet handed
  to a program (the System Program's `assign`), from the history and from the account itself.

Measured before it was built: in 1,055 busy wallets, 15% had been sent a fake within about a day
of activity, 768 fakes in all, 753 of them within ten minutes of a real payment. Comparing each
wallet's dust senders with another wallet's real addresses matched 5 (one end) and 0 (both
ends), so the matches aren't chance.

## The server

    HELIUS_API_KEY=... node apps/checkup/server.ts         # port 8080, or PORT

| Request | Answer |
|---|---|
| `POST /checkup/scan` `{"address": "..."}` | Everything above, from the last 500 transactions and the token accounts as they are now |
| `POST /checkup/permissions` `{"address": "..."}` | The token accounts' approvals and close rights, read fresh (the page asks after a fix) |
| `GET /checkup/blockhash` | A recent mainnet blockhash, for the page's transaction |
| `GET /checkup/health` | Scans today and the cap |

- **Privacy.** The address goes in the body, so Railway's request log never holds it. That log
  does hold each visitor's IP address and the path. The server itself writes no address or IP
  anywhere: it logs one line an hour with counts.
- **Cost.** About 50 Helius credits a scan (getTransactionsForAddress, about 10 per 100
  transactions), plus a few for the other reads and, where a scan names tokens we don't know,
  one call for their names.
- **Limits.** 8 scans per visitor per ten minutes, `CHECKUP_DAILY_SCANS` a day for everyone
  (2,000 by default), and a repeat of the same address within two minutes answered from memory.
- **Without Helius.** With `CHECKUP_RPC` set to another RPC, it reads the history one
  transaction at a time and misses transfers that only touch the wallet's token accounts.

It runs on Railway as its own service (`deploy/checkup/Dockerfile`); the site's Caddy passes it
the four paths above (`apps/site/deploy/Caddyfile`).

## What it doesn't do

- Read further back than the last 500 transactions.
- See a fake address that never sent the wallet anything.
- See permissions other programs keep (a marketplace listing, staking), or a Token-2022 token
  whose creator can move it out of any wallet.
- Stop a transaction while it's being signed. That's the wallet's job, and the check's
  (`neuron_check`) once a wallet adds it.
