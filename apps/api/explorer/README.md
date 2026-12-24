# Explorer

The read-only window on the chain, which the explorer and anyone else can look through.

The page readers see is [apps/site/explorer](../../site/explorer). How the window is set up is in the [deploy guide](../deploy/README.md).

When the calls in `apps/site/explorer/explorer.js` change, change `OVERVIEW` in `overview.ts` with them. A test compares the two.

## What may surprise you

- The node answers a read only between two of the model's Steps, so each one waits up to two seconds, and the page's overview makes about 130 of them. That is why they are read ahead and remembered.
- A node that restarts may go back to its last snapshot and write other blocks under the same numbers, so everything remembered is forgotten.
- A call whose `params` or `id` is nested more than 100 deep is refused before it is turned into text, with its whole batch.
- An account that pays no rent says so with the largest number there is. JavaScript rounds it up to one that a Rust client can't read, so it is put back.
- `neuron-node write` asks for `getLaneModels`, and `neuron-node check-answer` for `getAnswerProof` and `getBlockHeaders`. People run older copies of both, so no field of those answers may go or change.

## Must not

- Let a call write to the chain. The one exception is a notice, which [models](../models/README.md) checks and sends.
- Keep an error, or keep anything once the node has restarted.
