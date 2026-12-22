# Operators

Everything the server does for people who run part of the network: machines that check the chain, and machines that write answers.

The page they see is [site/operators](../../../site/operators). How to set it up is in the [terminal's deploy guide](../../../deploy/terminal/README.md).

## Use it

`llm/terminal.cjs` loads only [index.cjs](index.cjs):

```js
const operators = operatorsRoutes({ allowed, nodeUrl, lane, lists, startedAt, lastAsked, reports, lending, privately });
if (operators.takes(req.method, url)) return operators.answer(req, res, url);
```

`privately` is null unless private chats are on. Then a machine's take, words and answers calls are read whole and handed to it first ([private](../private/README.md)), and only a call it gives back null for goes on to the node.

## Routes

| Route | What it does |
|---|---|
| `GET /feed/operators` | The log of signed reports |
| `POST /feed/operators` | Takes one signed report |
| `GET /feed/operators/list` | Checkers, writers and machines waiting to join |
| `GET /feed/operators/status` | Where one machine stands |
| `GET /feed/operators/link`, `/mine` | Links a machine to a wallet, and lists a wallet's machines |
| `GET /sync/...` | What an operator's node downloads |
| `POST /sync/work/...` | Calls from machines that write answers |

## Files

| File | Its job |
|---|---|
| `routes.cjs` | Which route does what |
| `reports.cjs` | Opens the log of reports and asks our node for the block to compare |
| `operators.cjs` | Checks a report, and decides who is on the list |
| `writers.cjs` | Reads the node's files on the machines that write |
| `lending.cjs` | Wallet links, the trial and the gate's word to the node |
| `reconnecting.cjs` | Who was working just before a restart |
| `work.cjs`, `sync.cjs` | Pass calls and downloads on to the node |

Run its tests with `node --test 'apps/terminal/operators/*.test.cjs'`.

## Must not

- Load another feature's files. Use its `index.cjs`.
- Decide whether an answer is right. The node does that.
- Read `process.env`. What it needs is passed in.
