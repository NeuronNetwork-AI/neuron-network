# Contract

Answers the routes that have a schema, and writes the OpenAPI document from those schemas. The other routes are still answered by their feature, in `apps/api/server.cjs`.

## Use it

```ts
const api = createApi({ features, log });
await api.ready();
api.answer(req, res);
const document = await documentOf(features);
```

A feature is a Fastify plugin. It adds its routes with `typed(app)`, so what a route gives back is checked against its schema when the code is type-checked. Refusals sent from an error handler aren't, so the feature's route tests read each one with its schema.

## The document

[openapi.json](openapi.json) and the site's types, [apps/site/api-types.d.ts](../../site/api-types.d.ts), are written from the routes. After changing a route, run `npm run api:contract` and commit both. A test fails when they don't match.

GitHub also compares the document with the one a pull request goes into, and fails if a caller would break. For a break that is planned, add it to `planned-breaks.txt` on one line, and take it out once the change is on `main`. The tool prints it over two lines, so join them:

```
in API POST /feed/picks removed the required property `message` from the response with the `400` status
```

A new code in a refusal counts as a break too, because a page may handle only the codes it knows. A field that may be missing can be taken away without the check failing, so read the change to `openapi.json` in every review.

Only `picks`, `explorer`, `models`, `operators`, `story`, `profile`, `wallet-gate` and `chat` are in the document so far. The live feed's events have [types of their own](../story/events.ts). What each request that `/rpc` and `/sync` pass on to the node takes and gives isn't described in it, except for the upload of a model.

## Why it is so

- A body is read as JSON whatever type the page names, because pages have always been able to send one without it.
- `ready()` fails when a feature can't load, so a bad release stops at the start and doesn't answer errors.
- A route that writes its own answer, such as a log, calls `reply.hijack()` after the work that can fail. Fastify drops an error thrown after it, and the caller would wait for ever.
- Fastify sends a thrown value that isn't an error as a normal answer when a route's own error handler throws it on. Here it becomes an error first, so it is logged and answers 500. The log names an object's keys, and never what they hold.
- A caller that hangs up part way isn't a failure, so it isn't logged.
- An address nobody has, an address spelled with codes such as `%73`, a method an address doesn't take and a broken address all get an empty 404, as before.
- The text of a body is read as JSON only once all of it is there. Fastify closes the connection when its own reader fails, and a caller's next request would have to connect again.
- An answer is never cached, unless its route says how long it may be kept.
- Answers aren't checked against their schemas while the server runs. Tests check them, so a wrong schema can't take a working route down.
- A failed request is logged without its query, which can name a wallet.

## Must not

- Know any feature. The features are passed in.
- Count calls. A feature does that before its body is read.
