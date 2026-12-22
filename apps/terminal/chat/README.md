# Chat

A reader's own conversation with a model on Neuron Network. Each message and each reply is written on the chain, where anyone can read it.

The page they see is [apps/site/terminal](../../site/terminal). How to switch it on is in the [terminal's deploy guide](../../../deploy/terminal/README.md).

## Use it

`apps/terminal/server.cjs` loads only [index.cjs](index.cjs):

```js
const list = readerModels({ file, model, name });
const readers = await openRooms({ list, chain, llm, Session, modelAt, chatInfo, chatInfoLater, encoderOf, encoders, sessionsFile, nodeCopy, liveAddresses, log });
const chats = await readers.start({ passes, gated });
const routes = chatRoutes({ allowed, chats, refusedByGate });
if (routes.takes(req.method, url)) return routes.answer(req, res, url);
```

`chats` is null while the terminal is closed. `liveAddresses` is null on a chain without the model lane. `refusedByGate(error)` says if an error is the wallet gate turning a reader away.

## Routes

| Route | What it does |
|---|---|
| `GET /feed/chat` | Says if the terminal is open, how busy it is and which models are offered. Costs 1 call |
| `POST /feed/chat` with `{ text, chat?, model?, pass? }` | Sends a message. Without `chat` it opens a conversation. Costs 2 calls |
| `GET /feed/chat/events?chat=<id>` | Streams the conversation as Server-Sent Events. Costs 2 calls |

A gated model needs a good `pass` with every message. Reading a conversation needs none, because its words are on the chain. `POST /feed/holder`, where a wallet gets its pass, is answered in [access](../access/README.md). `OPTIONS /feed/chat` is answered in `apps/terminal/server.cjs`, with the other routes that pages post to.

The stream starts with `retry: 3000` and `hello`, which holds the conversation so far. It is pinged every 15 seconds. It ends after `closed`, or after `gone` when there is no such conversation.

## Files

| File | Its job |
|---|---|
| `routes.cjs` | Which route does what |
| `models.cjs` | Reads the list of models, and names the file each one's sessions are kept in |
| `rooms.cjs` | Opens each model for readers, and follows which ones are live |
| `chats.cjs` | The conversations, their limits, and the chain sessions they borrow |

Run its tests with `node --test 'apps/terminal/chat/*.test.cjs'`.

## Must not

- Send a message to a gated model without a pass the gate takes.
- Load the wallet gate, the story or anything from `packages/model-client/`. What it needs is passed in.
- Log a reader's words.
- Read `process.env`. Settings are passed in.
