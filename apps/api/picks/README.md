# Picks

Deals readers ten of the story's lines, and keeps what they think of them, signed by their wallets.

The page readers see is [apps/site/picks](../../site/picks). How to switch it on is in the [deploy guide](../deploy/README.md#readers-picks).

## What may surprise you

- An entry of the log proves by itself that the wallet made those picks, so the message, the signature and the address are all kept. The message's `Sheet` value is made from the ten lines' hashes, so picks can't be moved onto other lines.
- Changing a field, the message or the way a sheet is named makes the log and the saved sheets of earlier versions unreadable.
- A sheet counts only once the log has it, because the log is what the picks are.
- The log is written before the server saves which sheets are out, so a stop between the two leaves a sent sheet in the saved state. A restart drops the saved sheets whose picks the log already has from that wallet.
- Everything is checked before the reader is asked to sign, and again after.
- Lines other readers have begun on are dealt first, so several people read each line. The oldest 300 are held back, because they could be gone before the reader is done.
- The log can still be read while picks are closed.

## Must not

- Let a reader choose their lines.
- Read the clock or draw at random inside the rules. `picks-log.ts` passes both in.
