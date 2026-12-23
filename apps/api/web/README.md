# Web

The one list of the features that answer through the [contract](../contract/README.md). The server and the OpenAPI document are both made from it, so a feature can't be in one and missing from the other.

## Add a feature

Add its parts to `WebParts` and its routes to `everyFeature`. The type check then fails until both `apps/api/server.cjs` and [scripts/contract.ts](../scripts/contract.ts) give those parts. `server.cjs` isn't type-checked yet, so its tests cover that side.

## Must not

- Hold a rule of any feature.
