# Operators

Answers the machines that other people run for the network.

It decides which of them are shown as working. Some check the chain: they download it, run every block again and send signed reports. Others lend a graphics card and write the model's answers.

The page they see is [apps/site/operators](../../site/operators). How to set it up is in the [terminal's deploy guide](../deploy/README.md).

| Part | What it is about |
|---|---|
| `reports/` | The signed reports, and which checkers are on the list |
| `lending/` | Machines that write answers: a wallet's link, the trial, and the gate's word to the node |
| `sync/` | Downloads and calls for work, which are passed on to the chain's node |

Each part has its own `routes.ts`. [routes.ts](routes.ts) here joins them, and adds the list, which is made from two parts. The files that the node keeps about machines are read only in [node-files.ts](lending/node-files.ts).

## Use it

The [contract](../contract/README.md) answers its routes. `apps/api/server.cjs` and the list of features in [apps/api/web](../web/README.md) load only [index.ts](index.ts):

```ts
const operators = operatorsRoutes({ allowed, nodeUrl, lane, lists, startedAt, lastAsked, reports, lending });
```

What each address takes and answers is in [schemas.ts](schemas.ts), and in the document made from it. For an address under `/sync`, the schema covers only what this server says itself.

`reports`, `lists` and `lending` are null where that part is switched off. Its addresses then answer 404, with the reason.

## Older programs

Operators run programs they installed months ago, so what an address takes and answers can't change. These read it:

| Program | What it relies on |
|---|---|
| `neuron-node follow` ([follow.rs](../../chain/node/src/follow.rs)) | `/sync` and the `x-neuron-tip` header, a 410 for blocks that are gone, and `ok` in the answer to a report. A 404, or an answer that isn't JSON, makes it stop reporting until it is started again |
| `neuron-node write` ([write.rs](../../chain/node/src/write.rs)) | `/sync/work`, where a 204 means nothing to say, and a 429 or a 5xx means try again. Any other refusal is read as `error` and `message` |

The limits of each call are the node's own, from [outside.rs](../../chain/node/src/outside.rs). The words a wallet signs are the same as in `link_message` there, and the node refuses any others.

## Why it is so

- A report proves that the holder of a key said so, and when. It doesn't prove the blocks were run again, because a block's hash and state root are public. A report that disagrees is the one nobody can copy from here.
- A key can say anything on purpose, so a new one is listed after three reports that match our blocks, 15 minutes or more apart from first to last. Every report is in the log from the start.
- Only listed operators are weighed against each other over a block that differs. New keys can't mark one or shield one. When two say the same block differs, nobody is marked, because that is a real disagreement.
- An operator that has just found a block that differs may say so at once. If it is listed, it may do so even after the hour's reports are used up.
- A line of the log holds the text as it was signed and the signature, so anyone can check it with nothing else.
- Reports have four versions, and the log on the live server holds all of them. Version 2 says only whether every answer was run again. Version 3 counts them. Version 4 also counts the answers it took as recorded, for want of room, and names those models.
- Only four files or snapshots are sent at a time, because each one is large.
- The node sees only this server's address, so requests to join are counted here for each caller. Only one the node took is counted, so junk uses up nobody's allowance.
- The gate's word (`/sync/work/gate`) is never passed on from outside. Only this server tells the node which wallets pass.
- Each word of the gate is later than the one before, even when the clock steps back, because the node refuses an older one.
- A restart drops every machine at once. Those that were working just before it show as reconnecting for a while, so the list doesn't call them stopped.

- An address under `/sync` that nobody has says there is nothing to follow, where any other gets an empty 404. Operators' programs were written when it did.
- An error nobody expected while a report is taken answers an empty 500, as it always has, and is said in the server's log.
- A refused report leaves the connection open, because Fastify would close it and the machine reports again soon.
- A call for work is passed on as it arrives. This server never reads it, because it can be 4 MB.

## Must not

- Load another feature's files. Use its index file.
- Decide whether an answer is right. The node does that.
- Read `process.env`. What it needs is passed in.

Run its tests with `node --test 'apps/api/operators/**/*.test.*'`.
