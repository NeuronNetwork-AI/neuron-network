# neuron_settlement

Records the Neuron rollup's history on Solana, so any node or app can hold the chain's state to what Solana recorded. The sequencer posts a **checkpoint** (slot, blockhash, state root) for rollup blocks, and the program makes the posted history one unbroken line:

- **Forward only:** each checkpoint's slot must be greater than the last.
- **Linked:** each checkpoint names the previous checkpoint's blockhash (the first one names the rollup's genesis blockhash).
- **Tamper-evident:** every checkpoint is folded into a hash chain, `chain = sha256("neuron-settlement-chain-v1" ‖ prev ‖ slot ‖ blockhash ‖ state_root)`. Replaying the `CheckpointPosted` events must reproduce `RollupState.chain` (`packages/sdk/src/settlement.ts`).
- **Recent roots on chain:** the last 8 `(slot, state_root)` pairs, so `verify_state_root` can be checked on chain. [`neuron_bridge`](../neuron_bridge/README.md) proves withdrawals against them (by CPI). Keep the challenge period under ~7 checkpoint intervals, or no recent checkpoint is ever old enough to verify.

One `RollupState` PDA per rollup: `["rollup", chain_id u64 LE]`.

| Instruction | Signer | Notes |
|---|---|---|
| `initialize(chain_id, sequencer, genesis_blockhash, genesis_state_root)` | admin = the program's **upgrade authority** | Stops anyone from front-running the canonical PDA for a chain id (`NotUpgradeAuthority`). `neuron-node info` prints the genesis values. |
| `post_checkpoint(slot, blockhash, state_root, prev_blockhash)` | sequencer | Errors 6000 `Paused`, 6001 `SlotNotIncreasing`, 6002 `WrongParent`, 6004 `SlotGapTooLarge` (at most 1,000,000 slots past the latest, so one bogus checkpoint can't brick settlement), 6010 `LatestInvalidated` (the latest checkpoint was invalidated, and nothing is posted on top of it until a rewind) |
| `verify_state_root(slot, state_root)` | none | Fails while paused, for invalidated or unknown checkpoints (6003), and until the checkpoint is older than the challenge period (6005 `ChallengeWindowOpen`). Callers must pin the RollupState address they trust. |
| `set_sequencer` / `set_paused` / `set_challenge_period` | admin | Rotating the sequencer revokes the old key immediately |
| `invalidate_checkpoint(slot)` | admin | Marks a recent checkpoint unverifiable (a bad state root), and every recent one after it, since each of those was built on it. Fails with 6003 if no valid checkpoint has that slot. |
| `rewind(to_slot)` | admin, while paused | Resets the latest checkpoint to a valid recent one, invalidates everything after it, and folds a rewind record into the chain (`sdk: replaySettlementChain` handles `{ rewind: true }`) |
| `rewind_to(slot, blockhash, state_root)` | admin, while paused | For a good checkpoint that has left the recent 8. Makes the checkpoint given the latest one, invalidates every recent checkpoint except that one, and folds the same rewind record into the chain. Refuses a checkpoint that was invalidated (6011 `InvalidatedCheckpoint`). |
| `propose_admin` / `accept_admin` | admin, then the new admin | Two-step handover: a typo can't brick admin control |

**Recovering from a bad checkpoint.** `invalidate_checkpoint` stops the bad root, and everything built on it, from verifying. If that takes in the latest checkpoint, the sequencer's next post is refused. Then `set_paused(true)`, `rewind` to the last good checkpoint, and `set_paused(false)`: the node posts again from that block. `rewind` reaches the recent 8. A run of bad checkpoints, which a stolen sequencer key can post in seconds, pushes every good one out, and `rewind_to` is for that case: the admin names the good checkpoint in full, after `set_sequencer` has replaced the key.

**Interface note:** the sequencer node reads `RollupState` by raw byte offset to resync after restarts. Field order is fixed, and both a Rust unit test and `tests/neuron_settlement.ts` check the offsets.

## What a checkpoint proves

The program makes sure checkpoints form one consistent, append-only chain, each signed by the sequencer key, so the rollup's history can't be changed without it showing. Whether a state root is right is checked by running the chain again, which any following node does (the node's `replay` is the off-chain half of a fraud proof). Next is the layer that lets anyone show on Solana that a state root is wrong: a challenge window plus fraud proofs that re-execute a disputed block, or validity proofs. The admin key can replace the sequencer and rewind settlement to a checkpoint it names, and a rewind is folded into the chain too. The bridge matches this: withdrawals wait out the challenge period, and deposits have per-asset caps and a pause switch.


## Tests

`cargo test -p neuron_settlement --lib` (chain sensitivity, rewind domain, byte layout, invalidating a slot that is in the list twice, an invalidated latest checkpoint) and `tests/neuron_settlement.ts` (12 tests): genesis, a linked chain the SDK replays, rejecting backwards/unlinked/unauthorized checkpoints, two-step admin, the recent-roots ring, the raw byte layout, upgrade-authority-only initialize, pause/challenge-window/invalidation on verify, the slot-gap bound, rewind (with chain replay), an invalidated checkpoint taking the later ones with it and stopping new posts, and a rewind to a checkpoint that eight forged ones pushed out of the recent list.
