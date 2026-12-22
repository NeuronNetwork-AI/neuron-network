# Profile

A reader's profile, the one character they make for the story, and the page and picture that share its visit. The reader signs the profile with their wallet, and the same signature can send the character into the story.

The page they see is [apps/site/profile](../../site/profile). How to switch it on is in the [terminal's deploy guide](../../../deploy/terminal/README.md).

## Use it

`apps/terminal/server.cjs` loads only [index.cjs](index.cjs):

```js
const profiles = openProfiles({ file, asked, picked, cast, loves, chain, chainNo, chapterAt, turnMs, saved, site, fonts, emit });
const routes = profileRoutes({ allowed, file, site, profiles });
if (routes.takes(req.method, url)) return routes.answer(req, res, url);
```

`profiles` is null while characters are off. The log can still be read then, and a shared link goes to the story.

[apps/terminal/scripts/profiles-backup.cjs](../scripts/profiles-backup.cjs) uses `parseMessage` to check a copy of the log.

## What the story asks

The story uses `profiles.guests`:

| Name | What it does |
|---|---|
| `turn(chapter)` | Whose welcome the next turn belongs to, and which step of it |
| `wrote(line)`, `passed()` | That turn ended with a line, or without one |
| `playing(chapter)` | The readers' characters that play in this chapter |
| `noteLine(wallet, line)` | A line said by or to a character in the story |
| `saidOf(wallet)`, `staying(wallet)` | How many lines it has said, and whether it is in the story |
| `listing()`, `announce()`, `waiting()` | Who is in the story, telling the pages when that changes, and how many wait |
| `toJSON()` | What to save, given back as `saved` after a restart |

Other features report what a wallet did with `noteAsk` and `notePicks`.

## Routes

| Route | What it does | Calls |
|---|---|---|
| `GET /feed/profiles` | The log of signed profiles and visits | 10 |
| `GET /feed/profile?wallet=<address>` | One wallet's profile | 1 |
| `POST /feed/profile` with `{ wallet, name, character, visit }` | Gives the message to sign | 2 |
| `POST /feed/profile` with `{ message, signature }` | Saves the profile, and sends the character in if it says so | 2 |
| `GET /feed/share/<wallet>[/<n>]` | The page a shared link opens | 1 |
| `GET /feed/card/<wallet>/<n>.png` | The picture of that visit | 2 |

`OPTIONS /feed/profile` is answered in `apps/terminal/server.cjs`, with the other routes that pages post to.

## Files

| File | Its job |
|---|---|
| `routes.cjs` | Which route does what |
| `profiles-log.cjs` | Opens profiles from the log, and joins a signed profile to its character |
| `profiles.cjs` | Checks a signed profile, and knows what each wallet has done |
| `guests.cjs` | A character, the line it waits in, and its time in the story |
| `sharing.cjs` | The link, the page and the picture of one visit |
| `card.cjs` | Writes the page, and draws the picture in a second process |

Run its tests with `node --test 'apps/terminal/profile/*.test.cjs'`. To draw a real picture in them, get the typeface first with `NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh`, or name its folder in `NEURON_FONTS`.

## Must not

- Load the story's code or another feature's files. What wallets asked and picked is passed in.
- Count a profile that isn't in the log, where there is one.
- Send a display name to the model. Only the character's name goes there.
- Let a picture that goes wrong stop the story.
- Read `process.env`. What it needs is passed in.
