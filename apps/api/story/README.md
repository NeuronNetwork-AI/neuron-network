# Story

The live story: the cast takes turns on the chain, answers readers' questions, and every line is kept and posted to Solana.

The page readers see is [apps/site/story](../../site/story). How to switch each part on is in the [terminal's deploy guide](../deploy/README.md).

## Use it

`apps/api/server.cjs` loads only [index.ts](index.ts):

```js
const feed = openFeed({ recording });
const state = openState({ file, model });
const saved = state.load();
if (saved) feed.restore(saved);
const story = await openStory({ state, saved, feed, info, encode, castFile, seed, chain, restart, onNewChain, Session, lane, kept, turns, seasonTurns, pauseMs, sleep, soFar, asks, recordFile, pages, stopping, debug });
await story.carryOn({ picks, profiles });
const routes = storyRoutes({ allowed, files: { asks, story, pages }, asks: story.asks, feed, hello: () => story.hello() });
await story.run();
```

The server owns the chain and passes it in: `chain()` gives the current one, `restart()` starts it again, and `onNewChain(genesis)` tells the other features when the story moved to a new one. `asks` and `pages` are null while they are off.

| Name | What it is |
|---|---|
| `hello()`, `info()` | What a new viewer is told, and what the explorer and the health check say |
| `leaveTurn()`, `save()` | For a stop: the turn being written ends for viewers, and is written again after the restart |
| `chainNo`, `chapterAt`, `turnMs`, `sameChain`, `record`, `castNames()` | What picks and profiles need to know about the story |

Four scripts load the door too: [apps/api/scripts/asks-backup.cjs](../scripts/asks-backup.cjs) uses `parseMessage`, and [apps/api/scripts/pages-post.ts](../scripts/pages-post.ts), [apps/api/scripts/pages-check.cjs](../scripts/pages-check.cjs) and [tests/neuron_record.ts](../../../tests/neuron_record.ts) use `pages`. The small story models, still in `apps/api/server.cjs`, use the feed and the cast.

## Routes

| Route | What it does | Calls |
|---|---|---|
| `/feed`, any method | The live story, as Server-Sent Events | 0 |
| `GET /feed/story` | The record: every line and passed turn | 10 |
| `GET /feed/ask` | The log of readers' questions | 10 |
| `GET /feed/pages` | The pages posted to Solana from here | 10 |
| `POST /feed/ask` with `{ wallet, to, text }` | Gives the message to sign | 0 |
| `POST /feed/ask` with `{ message, signature }` | Puts the question in line | 0 |

`OPTIONS /feed/ask` is answered in `apps/api/server.cjs`, with the other routes that pages post to.

## Files

| File | Its job |
|---|---|
| `routes.ts` | Which route does what |
| `telling.ts` | The story itself: its turns, chapters, restarts and new chains |
| `plan.ts` | Who speaks next, to whom, and what the model is asked |
| `drawing.ts` | Draws one line, up to three times |
| `session.ts` | Picks up the model's session after a restart |
| `voices.ts` | The cast and the readers' characters as speakers |
| `characters.ts` | The words of each question, what counts as a line, and what the cast likes |
| `asks.ts` | Checks a signed question, and keeps the line of them |
| `asks-log.ts` | Joins the line of questions to its log and the feed |
| `feed.ts` | Sends events to viewers, and holds the last 600 |
| `saved.ts` | The file a restart goes on from |
| `pages.ts` | Cuts the record into pages and posts them. [pages-post.ts](../scripts/pages-post.ts) runs it by hand |
| `ports.ts` | What the story asks of the chain, picks and profiles |
| `posting.ts` | Starts posting pages from the settings |

The cast is [cast.json](cast.json). Run the tests with `node --test 'apps/api/story/*.test.cjs'`.

## Must not

- Load anything from `packages/model-client/`, or another feature's files. The chain, the tokenizer and the session class are passed in.
- Put a line on the feed that the model didn't write.
- Change or remove an entry of a log. The record and the questions only grow.
- Let Solana, a log or a saved file that goes wrong stop the story.
- Read `process.env`. What it needs is passed in.
