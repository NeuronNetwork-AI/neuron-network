# Story

The live story: the cast takes turns on the chain, answers readers' questions, and every line is kept and posted to Solana.

The page readers see is [site/story](../../../site/story). How to switch each part on is in the [terminal's deploy guide](../../../deploy/terminal/README.md).

## Use it

`llm/terminal.cjs` loads only [index.cjs](index.cjs):

```js
const feed = openFeed({ recording });
const state = openState({ file, model });
const asks = openAsks({ file, cast, chain, saved, onNoted, emit: feed.emit });
const pages = openPages({ file, url, key, id, program, log, priority });
const routes = storyRoutes({ allowed, files: { asks, story, pages }, asks, feed, hello });
if (routes.takes(req.method, url)) return routes.answer(req, res, url);
```

The turns themselves are still in `llm/terminal.cjs`.

Three scripts load the door too: [llm/asks-backup.cjs](../../../llm/asks-backup.cjs) uses `parseMessage`, and [llm/pages-check.cjs](../../../llm/pages-check.cjs) and [tests/neuron_record.ts](../../../tests/neuron_record.ts) use `pages`. The small story models, still in `llm/terminal.cjs`, use the feed and the cast.

## Routes

| Route | What it does | Calls |
|---|---|---|
| `/feed`, any method | The live story, as Server-Sent Events | 0 |
| `GET /feed/story` | The record: every line and passed turn | 10 |
| `GET /feed/ask` | The log of readers' questions | 10 |
| `GET /feed/pages` | The pages posted to Solana from here | 10 |
| `POST /feed/ask` with `{ wallet, to, text }` | Gives the message to sign | 0 |
| `POST /feed/ask` with `{ message, signature }` | Puts the question in line | 0 |

`OPTIONS /feed/ask` is answered in `llm/terminal.cjs`, with the other routes that pages post to.

## Files

| File | Its job |
|---|---|
| `routes.cjs` | Which route does what |
| `characters.cjs` | The words of each question, what counts as a line, and what the cast likes |
| `asks.cjs` | Checks a signed question, and keeps the line of them |
| `asks-log.cjs` | Joins the line of questions to its log and the feed |
| `feed.cjs` | Sends events to viewers, and holds the last 600 |
| `saved.cjs` | The file a restart goes on from |
| `pages.cjs` | Cuts the record into pages and posts them. It also runs by itself: `node apps/terminal/story/pages.cjs` |
| `posting.cjs` | Starts posting pages from the settings |

The cast is [llm/cast.json](../../../llm/cast.json). Run the tests with `node --test 'apps/terminal/story/*.test.cjs'`.

## Must not

- Load anything from `llm/`, or another feature's files. The chain, the tokenizer and the session class are passed in.
- Put a line on the feed that the model didn't write.
- Change or remove an entry of a log. The record and the questions only grow.
- Let Solana, a log or a saved file that goes wrong stop the story.
- Read `process.env`. What it needs is passed in.
