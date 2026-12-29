# Operators

Answers the machines that other people run for the network, and decides which are shown as working. Some check the chain, others lend a graphics card and write the model's answers.

The page readers see is [apps/site/operators](../../site/operators). How to set it up is in the [deploy guide](../deploy/README.md).

## Older programs

Operators run programs they installed months ago, so what an address takes and answers can't change:

- `neuron-node follow` reads `ok` in the answer to a report. A 404, or an answer that isn't JSON, makes it stop reporting until it is started again. It reads a 410 as blocks that are gone.
- `neuron-node write` reads a 204 as nothing to say, and a 429 or a 5xx as try again. It reads any other refusal's `error` and `message`.
- The words a wallet signs are those in [link_words.rs](../../chain/node/src/link_words.rs). The node refuses any others.
- The live log holds versions 1 to 4 of a report, and new nodes also send version 5, so all five must stay readable.
- A `neuron-node` older than 0.2.0 that finds a block that differs says why in words. Its report is refused with `old`, which names the version it needs. Its other reports are taken.

## What may surprise you

- A report proves that the holder of a key said so, and when. It doesn't prove the blocks were run again, because their results are public.
- A new key is listed only after three matching reports, 15 minutes or more apart from first to last. Only listed operators are weighed over a block that differs. When two say the same block differs, nobody is marked, because that is a real disagreement.
- A machine that can't check (`fault`) hasn't found anything different. Its report counts neither as a match nor against it, and it may send it before its four minutes are up, as with a block that differs.
- Which machines a wallet runs is answered only to a wallet that [signed in](../../../docs/outside-cards.md#signing-in-to-see-your-machines). The refusal is the same whether the wallet has machines or not.
- After a restart, machines that were working show as reconnecting for a while.

## Must not

- Tell anyone but the wallet's owner which machines it runs, or take a wallet's address in a web address.
- Take a new report with any field or text outside [its shape](../../../docs/checking-answers.md#what-a-report-may-hold). Reports are public, and an error message can hold a user name.
- Decide whether an answer is right. The node does that.
- Pass on the gate's word (`/sync/work/gate`) from outside. Only this server tells the node which wallets pass.
