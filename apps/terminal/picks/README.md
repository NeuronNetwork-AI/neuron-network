# Picks

Readers say which of the story's lines are good. A reader is dealt ten lines, marks each one "good", "not good" or "not sure", and signs all ten with their wallet.

The page they see is [apps/site/picks](../../site/picks). How to switch it on is in the [terminal's deploy guide](../../../deploy/terminal/README.md#readers-picks).

## Use it

`apps/terminal/server.cjs` loads only [index.cjs](index.cjs):

```js
const picks = openPicks({ log, logged, story, cast, chain, saved, onTaken });
picks.addLine(entry, hash);
const routes = picksRoutes({ allowed, file, picks });
if (routes.takes(req.method, url)) return routes.answer(req, res, url);
```

`picks` is null while picks are closed. The log can still be read then.

[apps/terminal/scripts/picks-backup.cjs](../scripts/picks-backup.cjs) uses `parseMessage` and `sheetId` to check a copy of the log.

## Routes

| Route | What it does |
|---|---|
| `GET /feed/picks` | The log of signed picks. Costs 10 calls |
| `POST /feed/picks` with `{ wallet }` | Deals ten lines |
| `POST /feed/picks` with `{ wallet, sheet, picks }` | Gives the message to sign |
| `POST /feed/picks` with `{ message, signature }` | Takes the signed picks |

Every post costs 5 calls. `OPTIONS /feed/picks` is answered in `apps/terminal/server.cjs`, with the other routes that pages post to.

## Files

| File | Its job |
|---|---|
| `routes.cjs` | Which route does what |
| `picks-log.cjs` | Opens picks from the story and the log, and counts a sheet once the log has it |
| `picks.cjs` | Deals lines, checks signed picks, and holds the limits |

Run its tests with `node --test 'apps/terminal/picks/*.test.cjs'`.

## Must not

- Load the story's record or another feature's files. The lines and the log are passed in.
- Count a sheet that isn't in the log.
- Let a reader choose their lines.
- Read `process.env`. What it needs is passed in.
