# neuron_check

On-chain protection for an ordinary Solana wallet. It checks the wallet's own rules inside each transaction it signs, and undoes the transaction if it breaks one. The money stays in the wallet.

A wallet app puts two steps around a transaction before the owner signs it: `begin` writes down what the wallet holds, and `end` compares. `withCheck` in [the SDK](../../packages/sdk/src/check.ts) does that for a list of instructions.

It protects a wallet from being tricked into signing, not from a stolen key. For that, the money has to sit in a vault: [neuron_allowance](../neuron_allowance/README.md).

Every instruction, account and error is in the [programs reference](../../apps/site/docs/programs.html).

## What it refuses

- More SOL, or more of a token, leaving in a period than its limit.
- Any of a token with no limit set. Drainers take what is worth most, and that is often a token the owner never made a rule for.
- Letting someone new spend the wallet's tokens, or more of them. Taking a permission away is fine.
- Giving away a token account, or handing the wallet itself to a program.
- Paying an address that begins or ends like a saved contact and is a different address, even inside the limits.
- Changing the rules inside a checked transaction, which could raise the limit and then spend it.

`begin` also refuses unless it comes first (compute settings and a nonce step are all that may be before it), this wallet's `end` comes last, and every account that can change was shown to it. So nothing can be hidden from the check or added after it.

What counts as leaving:

- A swap counts as the sold token leaving. What comes back is not set against it.
- SOL that programs take, such as the deposit for a new token account, counts.
- SOL or tokens moved into one of the wallet's own accounts count if someone else can close that account or spend from it.
- Moving a token between two of the wallet's own accounts doesn't count.

## What it leaves to other protections

- **A stolen key.** Whoever holds it can sign without the check. If the rules' `authority` is a second key, the wallet's key alone can't loosen the rules.
- **Fees.** Solana takes the fee even from a transaction the check refuses. `withCheck` won't wrap one whose priority fee could be more than the rules let leave, but fees are not added up over many transactions.
- **Things it doesn't watch:** stake accounts, positions held in other programs, compressed NFTs, Token-2022 confidential balances, and a token whose creator can move it out of any wallet.
- **Payments inside the limits to a stranger.** There is no list of known bad addresses.

## The judge

A wallet can also keep a record of its transactions (`init_record`). Then a transaction that sends half or more of its SOL, or of one of its tokens, to an address new to it is refused (`JudgeAsks`) until the owner confirms it. A wallet app tries the transaction out first, sees the answer in the logs, and asks the owner. The confirmed one starts with `begin_confirmed`, and the rules' authority signs it too when that is a second key.

It reads facts a drainer can't choose, and nothing else. The evidence, from real drains on mainnet, is in [the transfer judge's README](../../packages/model/judge/transfers/README.md).

- **Known** means the address gained in one of the wallet's last 50 checked transactions, at least ten minutes ago, or is a saved contact. The ten minutes are there because a drainer can pay itself a little first, to look known.
- **What leaves is added up over ten minutes,** so a drain in small pieces counts as one. A confirmed payment starts the ten minutes again.
- **It can't be left out.** `begin` works out the record's address from the wallet and reads it if it is there. A wallet with a record can't sign transactions ahead of time, because a drainer could send them hours apart.
- **It asks in one of two ways,** and the rules' authority is the one key that can change which. Strict is the default: a drainer who knows it can't get half of anything to a new address unasked. "Fewer asks" uses the trained judge's table, which bothers the owner less and lets 69% of drains through to a drainer who studies it ([the numbers](../../packages/model/judge/transfers/README.md#against-a-drainer-who-knows-the-answers)).
- **It doesn't stop** a drainer who takes less than half at a time, which is the limits' job. A new record knows the saved contacts and nobody else, so at first it asks about every large payment to anyone else. It knows no prices, so selling all of a token through a new pool looks like a drain.

## Sizes and cost

- At most 8 tokens with a limit and 32 contacts. One transaction can touch at most 12 of the wallet's token accounts, and 64 accounts in all when it keeps a record.
- One SOL payment costs 13,700 more compute units, and twelve token payments with 32 contacts 105,800. With a full record it is 45,900 and 186,900. The base fee stays the same. `npx ts-node scripts/check-cost.ts` measures it again.
- The rules and the record each take a deposit, which `close_rules` and `close_record` give back.

## On devnet

It is on Solana's test network at [`7ih4Mk7A2waGDDDCLMhBRVW3qv4pBqMybYzYiTfoXzsN`](https://explorer.solana.com/address/7ih4Mk7A2waGDDDCLMhBRVW3qv4pBqMybYzYiTfoXzsN?cluster=devnet) since 2026-12-08, and has no mainnet deployment. The upgrade of 2026-12-16 added the judge. The file there was built from commit `7a8c067` (317,328 bytes, SHA-256 `05d004e79ef31037aca07f57068dcbc16a6950a2ac3f6b92f5979c0874a77f1d`). The key that deployed it, `7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot`, can upgrade it.

Two scripts make a protected and an unprotected wallet there and ask both to sign the same transactions:

| Script | The protected wallet | The other |
|---|---|---|
| `npx ts-node scripts/check-demo.ts --cluster devnet` | [`9Z8Lewko…UQLno`](https://explorer.solana.com/address/9Z8LewkoVJ4fVkghGmuw6T6gcugJfB6X4WjZHcGUQLno?cluster=devnet) kept its 0.1 SOL (less fees) and $480 of $500 | [`3RMmLPUU…SiYr`](https://explorer.solana.com/address/3RMmLPUUBtyo1KtEmpJ5rLu66F7onFDub2RmRGV6SiYr?cluster=devnet) was emptied |
| `npx ts-node scripts/check-judge-demo.ts --cluster devnet`, where both have generous limits and one of them has a record | [`DR321WDh…buF1T`](https://explorer.solana.com/address/DR321WDhKLPPkG8CNoE3H2X1LdqvFJBtMwhoh2BbuF1T?cluster=devnet) was asked twice and kept $150 | [`DTBE9ZYE…KBZNf`](https://explorer.solana.com/address/DTBE9ZYE6579oQDcgmTLktHFBiwJ4izSJbkHGeKKBZNf?cluster=devnet) kept no dollars |

A deploy needs the newer program format, made as [neuron_allowance's README](../neuron_allowance/README.md#building-for-devnet) describes, with this program's file names. Rehearse an upgrade on a local validator with devnet's features, starting from devnet's own file, before you send it. The last rehearsal found a mistake that the tests hadn't.

## Tests

`cargo test -p neuron_check --lib`, and `tests/neuron_check.ts` and `tests/neuron_check_judge.ts` in `anchor test`.

The code refuses another program calling `begin` or `end`, and changing the rules from inside a checked transaction. Testing those two on chain takes a helper program.
