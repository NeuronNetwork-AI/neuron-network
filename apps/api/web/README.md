# Web

Answers every request, by connecting the features' routes to one server.

## Use it

```ts
const server = serveWeb({ host, port, origins, parts, health });
```

`parts` are what the features answer with, ready to use. `health` is asked each time someone calls `/health` or `/feed/health`. `origins` are the pages of other sites that may read the answers, beside the site on this machine.

`everyFeature` is the one list of the features that answer through the [contract](../contract/README.md). The server and the OpenAPI document are both made from it, so a feature can't be in one and missing from the other.

## Add a feature

Add its parts to `WebParts` and its routes to `everyFeature`, in `features.ts`. The type check then fails until both `apps/api/server.ts` and [scripts/contract.ts](../scripts/contract.ts) give those parts.

If a page posts to a new address, add it to `POSTED_FROM_PAGES` in `server.ts`, so a browser that asks first is let through.

## Why it is so

- A browser asks before a page of another address may post, so those addresses answer `OPTIONS`. The site's own page comes through the same address and never asks.
- The health is written before its answer begins, so a health that fails is answered as a fault.
- A port that is taken is an `error` of the server. Nobody listens for it, so it stops the start.

## Must not

- Hold a rule of any feature.
- Reach into the chain or the story. It is given what it needs, ready made.
- Make an allowance. It is given one, and every feature counts against it.
