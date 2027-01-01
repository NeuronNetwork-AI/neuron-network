# Operators

Answers the machines that other people run for the network, and decides which are shown as working. Some check the chain, others lend a graphics card and write the model's answers.

The page readers see is [apps/site/operators](../../site/operators). How to set it up is in the [deploy guide](../deploy/README.md).

## Versions

The list says which version each machine runs (`software`) and whether the network runs a newer one (`old`). The network's own version is its node's, asked once. A machine that writes answers says its version with its card check, which 0.1.0 doesn't send, so its version is null.

A machine's calls to the node carry its `User-Agent` when that names a `neuron-node` version, and nothing else of it. The node uses it to turn away versions older than `LANE_OLDEST_VERSION`.

## Older programs

Operators run programs they installed months ago, so what an address takes and answers can't change:

- `neuron-node follow` reads `ok` in the answer to a report. A 404, or an answer that isn't JSON, makes it stop reporting until it is started again. It reads a 410 as blocks that are gone.
- `neuron-node write` reads a 204 as nothing to say, and a 429 or a 5xx as try again. It reads any other refusal's `error` and `message`.
- The words a wallet signs are those in [link_words.rs](../../chain/node/src/link_words.rs). The node refuses any others.
- Installed programs send versions 1 to 4 of a report, which hold a time. They are checked as before and answered `ok`, and only a line without the time and without any words is kept (`told`). New ones send version 5, which has a day.
- A `neuron-node` older than 0.2.0 that finds a block that differs says why in words. The line kept names the block and leaves the words out.

## What may surprise you

- A report proves that the holder of a key said so, and when. It doesn't prove the blocks were run again, because their results are public.
- A new key is listed once the day of its first matching report is over. Only listed operators are weighed over a block that differs. When two say the same block differs, nobody is marked, because that is a real disagreement.
- A machine that can't check (`fault`) hasn't found anything different. Its report counts neither as a match nor against it.
- Which machines a wallet runs is answered only to a wallet that [signed in](../../../docs/outside-cards.md#signing-in-to-see-your-machines). The refusal is the same whether the wallet has machines or not.
- The models a machine that writes answers is listed with are those its cards last passed their check with, as the machine says. A machine that checks the chain names the models whose answers it takes as recorded, and the page shows the chain's others as the ones it checks.
- A machine that checks is `linked` once a wallet linked it before today (UTC), so the list doesn't show when its operator was at the machine. Among a wallet's machines one that only checks shows as `checking the chain`, and a linked one isn't listed as joining to write unless it asked to join.
- The list of cards (`/feed/operators/cards`) is what machines say of themselves. It names no machine, and which cards are refused is the node's decision ([the rule](../../../docs/outside-cards.md#cards-the-network-doesnt-use)).
- After a restart, machines that write answers and were working show as reconnecting for a while. Machines that check never do: it would show who had just been on.
- A second report of a key for the same day is answered `ok` and not kept. A program sends it again when it missed the answer to the first.
- A key may report eight differing blocks a day. The shared limit of 1,200 an hour holds only for new keys and for a key's second difference of a day and later, so nobody can use it up for the others.
- When the day can't be closed at midnight because a file can't be written, the list and the log stay as they were, and it is tried again a minute later.
- The server notes the last block of each day within minutes of midnight (`operators-day-ends.json`), because its node keeps only the newest 5,000 blocks. Until it has one, a report of that day is answered 503 and the program tries again.

## Must not

- Show anything about a checking machine finer than a day (UTC) or older than 30 days, except at once that a block differs, and that a new machine is pending. That goes for the list, the log, the counts, the order of lines and when a line appears. Why is in [what a report shows of its operator's day](../../../docs/checking-answers.md#what-a-report-shows-of-its-operators-day).
- Keep or log when a report arrived.
- Tell anyone but the wallet's owner which machines it runs, or take a wallet's address in a web address.
- Take a new report with any field or text outside [its shape](../../../docs/checking-answers.md#what-a-report-may-hold). Reports are public, and an error message can hold a user name.
- Decide whether an answer is right. The node does that.
- Pass on the gate's word (`/sync/work/gate`) from outside. Only this server tells the node which wallets pass.
