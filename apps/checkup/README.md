# Wallet check-up

The wallet check-up is a free safety check for any Solana wallet, with nothing to install and no key ever asked for. It reads an address on mainnet and tells the page at [`/checkup/`](../site/checkup) about two things: fake addresses made to look like ones the wallet really pays, and permissions that let someone else move its tokens.

```bash
HELIUS_API_KEY=... node apps/checkup/server.ts    # port 8080, or PORT
npm run checkup:test
```

It runs on Railway as its own service. The site's Caddy passes it the four paths under `/checkup/` that [apps/site/deploy/Caddyfile](../site/deploy/Caddyfile) names and no others, so a new route needs a line there.

What counts as a fake or a permission is decided in one place, [detect.js](../site/checkup/detect.js), which the page, this server and the [measurements](../../packages/model/judge/transfers/README.md#address-poisoning) all use.

## Must not

- See a key or a signature. The server is read-only. The page builds the one transaction a wallet is asked to sign, and [fix.js](../site/checkup/fix.js) refuses to make it anything but taking back permissions on the wallet's own token accounts.
- Write an address or an IP anywhere. An address comes in the request's body, because Railway's request log keeps the path. That log does hold each visitor's IP. The server's own log has counts, once an hour, and nothing else.
- Keep a real wallet in the test fixtures. They come from private people's wallets, so [make-fixtures.ts](make-fixtures.ts) swaps every address, signature and time.

## What may surprise you

- A scan costs about 50 Helius credits. `CHECKUP_DAILY_SCANS` caps the scans a day for everyone together (2,000 when unset).
- With `CHECKUP_RPC` set to another RPC, transfers that touch the wallet's token accounts and not the wallet itself are missed, and most tokens have no name.
- Someone else's right to close a token account can't be taken back by the wallet. Its holder can give it up. On wrapped SOL, closing takes the SOL.

## What it covers

- The wallet's last 500 transactions.
- Fake addresses that have sent the wallet something.
- Permissions on the wallet's own token accounts. Permissions other programs keep (a marketplace listing, staking), and a Token-2022 token whose creator can move it out of any wallet, are outside what it reads.
- Stopping a transaction while it's being signed is the wallet's job, and [the check's](../../programs/neuron_check/README.md) in a wallet that adds it.
