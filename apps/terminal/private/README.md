# Private

A reader's question that is never written on the chain. Two machines the team approved write the answer, it goes only to the person who asked, and a receipt is kept that lets them prove the answer later.

Off unless the terminal is started with `PRIVATE_CHATS=1` ([deploy guide](../../../deploy/terminal/README.md#private-chats)). The page is [site/terminal](../../../site/terminal): a Private switch under the box, shown only where these routes are open.

## Use it

`llm/terminal.cjs` loads only [index.cjs](index.cjs):

```js
const approved = approvedMachines(file);
const link = new WorkLink({ genesis, standing, chances });
const desk = new PrivateDesk({ models: chats, approved, link, receipts: new Receipts(receiptsFile), log });
const operators = operatorsRoutes({ ..., privately: (call) => link.call(call) });
const routes = privateRoutes({ allowed, desk, log });
```

`models` is the chat feature's `ChatRooms`: its `wording(id)` and `wordingAt(address)` say how a message becomes the tokens a model reads. `standing(key)` is what the node's `lane-operators.json` says the machine has done.

## How a question travels

1. Two approved machines that asked for work in the last minute holding the model are picked at random.
2. Each gets the same question at its next take: a conversation waiting on the model lane, with the same seed, that was never on the chain. The machine writes it with `neuron-node write` as it would any request. Its takes are held while it writes, so it takes no other work, its words are dropped, and its answer is kept here. None of it reaches the node.
3. The two answers must be the same: tokens, how they ended and the engine's work fingerprint. Otherwise the reader gets an error and no answer.
4. The receipt's fingerprint is the sha256 of a 32-byte salt, the model's address, then the question's tokens and the answer's, each as a count and the tokens, all u32 little-endian. The salt goes only to the reader. The receipt keeps the fingerprint (its id), the model, the two machines and the time.
5. To check, the reader shows the receipt's id, the salt, the message, the answer and the answer's tokens. The question is turned into tokens again the way it was sent, the tokens must read as the answer, and the fingerprint must come out the same.

## Not yet

- The receipt is kept in the terminal's own log, not on the chain. Each entry is what an on-chain record would hold.
- Nothing checks that a machine runs a build that keeps nothing. `neuron-node write` keeps a finished conversation's working memory in its cache for the next turn, in memory, and nothing deletes it on purpose.
- A private message is one question and one answer, with no conversation before it, and its words aren't streamed as they are written.
- Models kept for holders aren't offered privately.

## Routes

| Route | What it does |
|---|---|
| `GET /feed/private` | Says whether private answers are open here. Costs 1 call |
| `POST /feed/private` with `{ text, model }` | Answers a question privately: `{ reply, tokens, ended, receipt: { id, model, machines, recorded }, salt }`. Costs 2 calls |
| `POST /feed/private/check` with `{ receipt, salt, prompt, answer, tokens }` | Says whether that question and answer are the ones the receipt was given for: `{ match, why?, receipt? }`. Costs 2 calls |
| `GET /feed/private/receipt?id=<id>` | A receipt as it is kept: `{ id, model, machines, at }`. Costs 1 call |

The question and the answer travel only in request bodies, so no request log holds them.

## Files

| File | Its job |
|---|---|
| `machines.cjs` | The list of machines the team approved, read again when it changes |
| `account.cjs` | A question in the shape a machine takes work in: a model lane conversation that waits on an answer |
| `link.cjs` | Hands a question to a machine over the link it already has with the terminal, and takes its answer |
| `receipt.cjs` | The salted fingerprint of an answer, and the log of receipts |
| `desk.cjs` | Asks two machines, compares their answers, and gives the answer and its receipt back; checks a receipt |
| `routes.cjs` | Which route does what |

Run its tests with `node --test 'apps/terminal/private/*.test.cjs'`.

## Must not

- Log, keep or write to disk a question or an answer.
- Pass a private question's words or answer on to the node.
- Read `process.env`. Settings are passed in.
