# Picks

Collects what readers think of the story's lines, signed by their wallets.

It decides which lines a reader is dealt and what counts as a signed set of picks. A reader is dealt ten lines, marks each one "good", "not good" or "not sure", and signs all ten with their wallet.

The page they see is [apps/site/picks](../../site/picks). How to switch it on is in the [terminal's deploy guide](../deploy/README.md#readers-picks).

## Use it

`apps/api/server.ts` loads only [index.ts](index.ts):

```js
const picks = openPicks({ log, logged, story, cast, chain, saved, onTaken });
picks.addLine(entry, hash);
const api = createApi({ features: [picksRoutes({ allowed, file, picks })], log });
api.answer(req, res);
```

`picks` is null while picks are closed. The log can still be read then.

[apps/api/scripts/picks-backup.ts](../scripts/picks-backup.ts) uses `parseMessage` and `sheetId` to check a copy of the log.

## Routes

| Route | What it does | Types |
|---|---|---|
| `GET /feed/picks` | The log of signed picks. Costs 10 calls | |
| `POST /feed/picks` with `{ wallet }` | Deals ten lines | `DealInput`, `DealtSheet` |
| `POST /feed/picks` with `{ wallet, sheet, picks }` | Gives the message to sign | `PrepareInput`, `MessageToSign` |
| `POST /feed/picks` with `{ message, signature }` | Takes the signed picks | `SubmitInput`, `TakenSheet` |

Every post costs 5 calls, or nothing while picks are closed. `OPTIONS /feed/picks` is answered in [apps/api/web](../web/README.md), with the other addresses that pages post to.

## Why it is so

- An entry of the log proves by itself that the wallet made those picks, so the message, the signature and the address are all kept. The message names its lines by turn number and by one `Sheet` value, the sha256 of the ten lines' hashes in the record, so picks can't be moved onto other lines.
- Only one way of writing a message is accepted ("Line 7", never "Line 007"), so a text that says the same thing differently is never taken.
- Lines other readers have begun on are dealt first, so several people read each line. The oldest 300 are held back, because they could leave the window before the reader is done.
- Everything is checked before the reader is asked to sign, and again after. Only the dealt sheet is remembered in between.
- A sheet counts only once the log has it, because the log is what the picks are.
- A restart brings back the saved sheets, except the ones whose picks the log already has from that wallet. The log is written before the state is saved, so a stop between the two leaves a sent sheet in the saved state.
- A wallet or an address on the network is remembered only once it has sent or been dealt a sheet, so made-up wallets don't fill the memory.
- The model's exact words are shown beside a line only where they say more than the line does.
- The saved sheets and the log hold entries from earlier versions. Changing a field, the message or the way a sheet is named makes those unreadable.

## Must not

- Load the story's record or another feature's files. The lines and the log are passed in.
- Count a sheet that isn't in the log.
- Let a reader choose their lines.
- Read the clock or draw at random inside the rules. `picks-log.ts` passes both in.
- Read `process.env`. What it needs is passed in.

Run its tests with `node --test 'apps/api/picks/tests/*.test.*'`.
