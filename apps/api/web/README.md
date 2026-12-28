# Web

Answers every request, by connecting the features' routes to one server.

## Add a feature

Add its parts to `WebParts` and its routes to `everyFeature`, in `features.ts`. The type check then fails until both `apps/api/server.ts` and [scripts/contract.ts](../scripts/contract.ts) give those parts. The server and the OpenAPI document are both made from `everyFeature`, so a feature can't be in one and missing from the other.

If a page posts to a new address, add it to `POSTED_FROM_PAGES` in `server.ts`. A browser asks before a page of another site may post, and is refused without it. The site's own page never asks, so you won't see it there.

## Must not

- Hold a rule of any feature, or reach into the chain or the story. It is given what it needs, ready made.
- Make an allowance. Every feature counts against the one it is given.
