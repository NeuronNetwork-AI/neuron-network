# neuron_receipts

Keeps proof on chain of what an assistant did, so anyone can check later that a receipt is real and that none was dropped or changed. Receipts hold salted hashes, so the proof shows what happened without showing what was said.

Every model call and tool call becomes a receipt. Receipts are posted in batches, and the batch's root, one hash, is all that goes on chain. Each assistant has one log of a fixed size, so a batch costs a transaction fee and no new account.

The client side, with the receipts' format and hashes, is [packages/sdk/src/receipts.ts](../../packages/sdk/src/receipts.ts). The program runs on local validators, with no deploy on devnet or mainnet.

## What it proves, and what it doesn't

- A receipt says what the assistant's runtime *says* happened, and that this hasn't changed since it was posted. It doesn't prove that the model really gave that answer.
- Every batch is folded into one hash in the log. Replaying the `BatchPosted` events must end on it, so a dropped or changed batch shows.
- A log that is closed and made again starts from a different hash, so it can't pass for the old one. Its old batches can be proven from their events.
- A payment from [neuron_allowance](../neuron_allowance/README.md) carries its receipt's hash as `memo`, which ties the payment to the receipt.

## What may surprise you

- `verify_receipt` reaches the last 8 batches. Older ones are proven from the events.
- A program that calls `verify_receipt` must name the log address it trusts, because anyone can create a log.
- `post_batch` names the batch number it expects, so sending it again can't post a batch twice.
- Publish each batch's file. Without it the receipts can't be checked once the runtime is gone. `publishableBatch` in the SDK gives the exact bytes.

## Must not

Put a prompt, an answer, a tool's input or its result on chain. A receipt holds their hashes and nothing more, each mixed with a random salt, so a short or guessable text can't be worked out from it. Giving out one salt opens one receipt.

## Tests

`cargo test -p neuron_receipts --lib`, and `tests/neuron_receipts.ts` in `anchor test`.
