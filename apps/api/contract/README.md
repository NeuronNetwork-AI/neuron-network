# Contract

Answers the routes that have a schema, and writes the OpenAPI document from those schemas. The other routes are still answered by their feature, in `apps/api/server.cjs`.

## Use it

```ts
const api = createApi({ features, log });
api.answer(req, res);
const document = await api.document();
```

A feature is a Fastify plugin. It adds its routes with `typed(app)`, so what a route gives back is checked against its schema when the code is type-checked.

## Why it is so

- A body is read as JSON whatever type the page names, because pages have always been able to send one without it.
- An address nobody has, a method an address doesn't take and a broken address all get an empty 404, as before.
- Answers aren't checked against their schemas while the server runs. A test checks them, so a wrong schema can't take a working route down.
- A failed request is logged without its query, which can name a wallet.

## Must not

- Know any feature. The features are passed in.
- Count calls. A feature does that before its body is read.
