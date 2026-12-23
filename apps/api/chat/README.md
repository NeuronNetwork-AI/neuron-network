# Chat

A reader's own conversation with a model on Neuron Network. Each message and each reply is written on the chain, where anyone can read it. It hides how all the conversations share a few sessions on the chain.

The page they see is [apps/site/terminal](../../site/terminal). How to switch it on is in the [terminal's deploy guide](../deploy/README.md#readers-own-terminals).

## Use it

`apps/api/server.ts` loads only [index.ts](index.ts):

```js
const list = readerModels({ file, model, name });
const readers = await openRooms({ list, chain, llm, Session, modelAt, chatInfo, chatInfoLater, encoderOf, encoders, sessionsFile, nodeCopy, liveAddresses, log });
const chats = await readers.start({ passes, gated });
const features = everyFeature({ allowed, chat: { chats, refusedByGate }, explorer, picks });
```

`chats` is null while the terminal is closed. `liveAddresses` is null on a chain without the model lane. `refusedByGate(error)` says if an error is the wallet gate turning a reader away.

## Routes

`GET` and `POST /feed/chat` and `GET /feed/chat/events` are described in [openapi.json](../contract/openapi.json), from the schemas in [schemas.ts](schemas.ts).

Asking how the terminal stands costs 1 call, and a message or a stream costs 2. Nothing is counted while the terminal is closed.

A gated model needs a good `pass` with every message. `POST /feed/holder`, where a wallet gets its pass, is answered in [wallet-gate](../wallet-gate/README.md). `OPTIONS /feed/chat` is answered in [apps/api/web](../web/README.md), with the other addresses that pages post to.

The stream starts with `retry: 3000`, so a page that drops comes back after three seconds. Its `hello` holds the latest answers and the one being written, so it goes on from there. It is pinged every 15 seconds.

## Why it is so

- The chain keeps a few sessions for readers, made once and reused, because each one holds a large deposit. A conversation borrows one and adds each message to it, so only the new words are computed. One that lost its session, or filled it, starts over from the system message and as many of its latest turns as fit.
- There is always one session more than replies written at once, so a reply never waits for a session.
- A session that fails may be left anywhere, so the next message starts it over. After three fails running it stays on the chain and a new one is made.
- Conversations live in memory, so a restart ends them. The sessions' addresses are kept in a file, so a restart uses the same accounts. A file with no owner in it is from before readers had a key of their own, and holds the story key's sessions.
- An id is the only key to a conversation. Whoever has it may continue the conversation, because a reader's address on the network can change. Reading one needs no pass either, because its words are on the chain.
- A message can't hold `<|` or `|>`, which would let it pose as the system or the model.
- The system message is the model family's own, and a request to keep answers short. Without the first a small model made up products of ours, and without the second it wrote long lists. It says nothing about Neuron Network, because a small model repeats such facts back wrong.
- A model added to the lane is read from the node's own copy, in the background, because 4 GB takes a while and the story goes on meanwhile. Its tokenizer has to give a line back unchanged, which shows that it is this model's.

Run its tests with `node --test 'apps/api/chat/tests/*.test.*'`.

## Must not

- Send a message to a gated model without a pass the gate takes.
- Load the wallet gate, the story or anything from `packages/model-client/`. What it needs is passed in.
- Log a reader's words.
- Read `process.env`. Settings are passed in.
