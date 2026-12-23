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
const feature = storyRoutes({ allowed, files: { asks, story, pages }, asks: story.asks, feed, hello: () => story.hello() });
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

## Parts

| Where | Its job |
|---|---|
| [telling.ts](telling.ts) | The story itself: its turns, chapters, restarts and new chains. `plan.ts` picks who speaks, and `drawing.ts` draws the line |
| [words/](words) | What the model is asked, what counts as a line in its answer, and what counts as an echo |
| [asks/](asks) | Readers' questions: the message a wallet signs, the line they wait in, and their log |
| [pages/](pages) | The story on Solana: the text of a page, where one ends, the program's instructions, and the posting |
| [routes.ts](routes.ts), [schemas.ts](schemas.ts) | The addresses, as they stand in the [contract](../contract/README.md) |
| [feed.ts](feed.ts), [events.ts](events.ts) | The live feed, which holds the last 600 events, and the type of every event |
| [saved.ts](saved.ts), [session.ts](session.ts) | What a restart goes on from: the saved file, and the model's session |
| [ports.ts](ports.ts) | What the story asks of the chain, picks and profiles |

## Why it is so

- A turn is saved as soon as its line is told, before the chain is asked anything more. A crash after that save goes on with the next turn. Only a kill between the line and its save, which follow each other without a wait, can still tell a turn twice.
- An answer that copies its question or a recent line is drawn again, three times at most. A small model that sees itself copying copies more.
- Words the line doesn't use are taken back from the model's session, so the model reads only what viewers saw.
- A page says where the last one ended, and the program refuses one that doesn't follow. After a send that went wrong, the record on Solana says where to go on.
- Pages are sent without a websocket. A node's websocket can go quiet, and the wait has to end.
- The live feed opens for every method, but the contract names only `GET`.

The cast is [cast.json](cast.json). Run the tests with `node --test 'apps/api/story/**/*.test.{cjs,ts}'`.

## Must not

- Load anything from `packages/model-client/`, or another feature's files. The chain, the tokenizer and the session class are passed in.
- Put a line on the feed that the model didn't write.
- Change or remove an entry of a log. The record and the questions only grow.
- Let Solana, a log or a saved file that goes wrong stop the story.
- Read `process.env`. What it needs is passed in.
