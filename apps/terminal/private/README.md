# Private

A reader's question that is never written on the chain. Two machines the team approved write the answer, it goes only to the person who asked, and a receipt is kept that lets them prove the answer later.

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
