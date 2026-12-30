# neuron_settlement

Records Neuron Network's history on Solana, as a line of checkpoints that can't be changed without it showing, so any node or app can hold the chain's state to what Solana recorded.

A checkpoint is a block's number, its hash and the chain's fingerprint after it (the state root). Each one must come after the last and name the last one's hash, and all of them are folded into one hash in the account. The chain's own node posts them ([how it is set up](../../apps/chain/README.md)).

Every instruction, account and error is in the [programs reference](../../apps/site/docs/programs.html).

## What a checkpoint proves

The program makes sure checkpoints form one line, each signed by the sequencer's key, so the chain's history can't be changed without it showing. Whether a state root is right is checked by running the chain again, which any following node does. Fraud proofs, which let anyone show on Solana that a state root is wrong, are next. The admin's key can replace the sequencer and rewind to a checkpoint it names, and a rewind is folded into the hash too.

[neuron_bridge](../neuron_bridge/README.md) pays withdrawals against these checkpoints, so it waits out the challenge period first.

## Recovering from a bad checkpoint

1. If the sequencer's key was stolen, replace it first with `set_sequencer`. The old key stops working at once. Give the node the new one, or its posts fail.
2. `invalidate_checkpoint` stops the bad root, and every recent one after it, from being used. If that takes in the latest one, the sequencer's next post is refused.
3. `set_paused(true)`.
4. `rewind` to the last good checkpoint. It reaches the last 8. A stolen key can push every good one out in seconds, and then `rewind_to` takes the good checkpoint written out in full. It stops every other recent checkpoint from being used, and refuses one that was invalidated.
5. `set_paused(false)`. The node posts again from that block.

After a chain was restored from a backup, steps 3 to 5 are enough. Rewind to the last checkpoint that the restored chain has. Then restart the node, or it may wait for the old block number before it posts again.

A rewind is folded into the hash too, so it stays visible.

## What may surprise you

- The last 8 checkpoints are the ones that can be verified. Keep the challenge period under about 7 checkpoints' time, or none is ever old enough to use.
- The key that can upgrade the program is the one that can start a chain's record. Otherwise anyone could take a chain's address first. `neuron-node info` prints the values to start it with.
- A checkpoint may be at most 1,000,000 blocks past the last, so one wrong number can't block the line for good.
- A program that calls `verify_state_root` must name the `RollupState` address it trusts.
- A new admin has to accept, so a typing mistake can't lose the admin's key.
- The node reads the account by byte position and the errors by number. Add new fields and new errors at the end, and nowhere else.

## Tests

`cargo test -p neuron_settlement --lib`, `tests/neuron_settlement.ts` in `anchor test`, and `npm run chain:settlement-e2e` with a real node.
