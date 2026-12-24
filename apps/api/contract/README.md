# Contract

Answers the routes that have a schema, and writes the OpenAPI document from those schemas.

## After changing a route

1. Run `npm run api:contract`, and commit both files it writes: [openapi.json](openapi.json) and the site's types, [apps/site/api-types.d.ts](../../site/api-types.d.ts). A test fails when they don't match the routes.
2. GitHub fails a pull request that would break a caller. A new code in a refusal counts, because a page may handle only the codes it knows.
3. For a break that is planned, add it to `planned-breaks.txt` on one line, and take it out once the change is on `main`. The tool prints it over two lines, so join them:

   ```
   in API POST /feed/picks removed the required property `message` from the response with the `400` status
   ```

4. Read the change to `openapi.json` in every review. The check doesn't notice when a field that may be missing is taken away.

## What may surprise you

- A route that writes its own answer, such as a log, calls `reply.hijack()` after the work that can fail. Fastify drops an error thrown after it, and the caller would wait for ever.
- Answers aren't checked against their schemas while the server runs, so a wrong schema can't take a working route down. Tests check them, and a refusal sent from an error handler is checked only there.
- The live feed's events aren't in the document. They have [types of their own](../story/events.ts).

## Must not

- Know any feature. The features are passed in.
- Count calls. A feature does that before its body is read.
