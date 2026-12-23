# Profile

Keeps readers' profiles, and shows what their characters did in the story.

A profile is a wallet and the one character it may send into the story. A visit there gets a page and a picture to share.

A reader signs their profile with their wallet, and the same signature can send the character into the story. The page they see is [apps/site/profile](../../site/profile). How to switch it on is in the [terminal's deploy guide](../deploy/README.md#readers-characters-and-profiles).

## Use it

`apps/api/server.ts` loads only [index.ts](index.ts):

```js
const profiles = openProfiles({ file, asked, picked, cast, loves, chain, chainNo, chapterAt, turnMs, saved, site, fonts, emit });
const api = createApi({ features: [profileRoutes({ allowed, file, site, profiles })], log });
await api.ready();
api.answer(req, res);
```

`profiles` is null while characters are off. The log can still be read then, and a shared link goes to the story.

[apps/api/scripts/profiles-backup.ts](../scripts/profiles-backup.ts) uses `parseMessage` to check a copy of the log.

## Routes

| Route | What it does | Calls |
|---|---|---|
| `GET /feed/profiles` | The log of signed profiles, and of what their characters did | 10 |
| `GET /feed/profile?wallet=<address>` | One wallet's profile | 1 |
| `POST /feed/profile` with `{ wallet, name, character, visit }` | Gives the message to sign | 2 |
| `POST /feed/profile` with `{ message, signature }` | Saves the profile, and sends the character in if it says so | 2 |
| `GET /feed/share/<wallet>[/<n>]` | The page a shared link opens. `n` is the turn of any line of the visit, and without it the page shows the latest | 1 |
| `GET /feed/card/<wallet>/<n>.png` | The picture of that visit | 2 |

`OPTIONS /feed/profile` is answered in [apps/api/web](../web/README.md), with the other addresses that pages post to.

## What the story asks

The story writes the turns, and `profiles.guests` says whose turn it is:

- `turn(chapter)` gives the character being welcomed and the step it is at: it arrives, it speaks, a friend answers. Asking twice gives the same answer. Only `wrote(line)` or `passed()` moves the welcome on.
- After its welcome a character stays. `playing(chapter)` gives the ones that play in a chapter, and `noteLine(wallet, line)` keeps what they say and what is said to them.
- `toJSON()` is saved with the story and given back as `saved`.

Other features report what a wallet did with `noteAsk` and `notePicks`.

## Why it is so

- An entry of the log proves by itself that the wallet chose that profile, so the message, the signature and the address are all kept.
- Everything is checked before the reader is asked to sign, and again after. Nothing is remembered in between.
- A character's name goes into the model's prompt, onto a public page and onto the chain for good, and the model is small enough to repeat what it is told. So only the name is typed, in letters only, and the rest is picked from lists.
- A name belongs to one character in the story at a time, so the story can tell them apart.
- With ten or more waiting, a friend no longer answers, so the line moves faster.
- With more characters than fit in a chapter, the ones that played longest ago play next. When the story is full, the one there longest leaves.
- A welcome that a restart cuts short starts over.
- A wallet with no profile gets an ordinary answer and not a 404, because every reader's wallet starts that way, and a browser writes a 404 into its console as an error.
- A shared link's page sends a person on with a script and not with a redirect, because a link preview would follow a redirect past the picture.
- A picture is drawn by a second process, because the drawing library is native code and could take the story down with it. Whatever goes wrong there, the answer is "no picture".
- A visit that is over doesn't change, so browsers may keep its picture for a day. A picture that couldn't be drawn is never kept.
- A visit in the log may not say what the character was. The profile's own character fills that in when it is still the same one.
- The addresses of a page and a picture are compared as they were sent. An address spelled with codes such as `%37` names no visit.

## Must not

- Load the story's code or another feature's files. What wallets asked and picked is passed in.
- Count a profile the log refused.
- Send a display name to the model. Only the character's name goes there.
- Put a reader's or the model's words into the page without escaping them.
- Change the message, a field of the log or a field of what is saved. Older entries would become unreadable.
- Read `process.env`. What it needs is passed in.

Run its tests with `node --test 'apps/api/profile/tests/*.test.*'`. To draw real pictures in them, get the typeface first with `NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh`, or name its folder in `NEURON_FONTS`.
