# sdk

TypeScript clients for Neuron Network's Solana programs in [`programs/`](../../programs): spending allowances for AI assistants, receipts anyone can verify, wallet checks, checkpoints and the bridge. It holds the parts of them that run off chain: hashes, proofs and checks before sending.

Import it from its source in this repository:

```ts
import { receiptLeaf, cpiEventsOf } from "../packages/sdk/src";
```

After changing a program, run `anchor build` and then `npm run sync-idl`. `anchor test` does both.

## Must not

- Have `idl/` edited by hand. `npm run sync-idl` copies it from the built programs, and copies the same files for the site's explorer.
- Be trusted to enforce a rule. The allowance's rules are here again to check a spend before it is sent and to show what is left. The program decides.
- Use floating point for money. `money.ts` turns dollars into base units and back in whole numbers.

## What may surprise you

`withCheck`, which puts the wallet check around a transaction, refuses one whose priority fee could be more than the wallet's rules let leave. Solana takes that fee even when the check refuses the transaction, so the program can't limit it.
