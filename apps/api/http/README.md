# HTTP

Reads a request and answers it, the same way in every feature.

## What may surprise you

- A viewer is told apart by `X-Real-IP`, which the host's edge sets and the site passes on, and otherwise by the connection. The header counts only from a private network's address, where the site's own proxy is, and only its last value, the one the nearest proxy wrote. `X-Forwarded-For` is never read, because a visitor can write it. An IPv6 address counts as its first 64 bits, the part a household or a server is given whole, so nobody gets more calls by moving through their own range. The total for everyone together holds whatever the address is.
- The node can turn a request down before it has read the body, so `pass` lets the rest of the body go by.
- `sendLog` sends whole lines only, so a reader never gets part of an entry.
- A failed request is logged without its query, which can name a wallet.

## Must not

- Know any feature, its routes or its rules.
- Keep a count of its own. `apps/api/server.ts` makes one with `allowance`, and every feature gets that one as `allowed`. Work only one feature does, and that a stranger could use to spend everybody's calls, gets a count of its own there: signing and checking [tokens](../private-questions/README.md) does.
