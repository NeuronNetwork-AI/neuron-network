# neuron_check

On-chain protection for an ordinary Solana wallet: rules the wallet saves about its own transactions, and a check of those rules that runs inside each transaction. The money stays in the wallet. Nothing is moved into a vault.

A wallet app puts the check around a transaction before the owner signs it. If the transaction would break a rule, the program refuses, and Solana undoes the whole transaction. Nothing leaves.

This is the lighter of two kinds of protection. The other is [neuron_allowance](../neuron_allowance/README.md), a vault that holds the money itself and can't be gone around. The check protects a wallet from being tricked into signing. A wallet whose key has been stolen needs the vault (see [What it leaves to other protections](#what-it-leaves-to-other-protections)).

**Status.** Live on Solana's test network (devnet) since 2026-12-08, with [two wallets side by side](#on-devnet) there. It has no mainnet deployment. [The judge](#the-judge) is on devnet since 2026-12-16, with [its own pair of wallets](#the-judge-on-devnet).

## How it works

A checked transaction has the check's two steps around everything else:

```
begin      writes down the SOL the wallet holds and each of its token accounts
  ...      the transaction's own instructions
end        compares, and refuses the whole transaction if a rule is broken
```

`begin` reads the transaction it is in (Solana's instructions sysvar) and refuses unless the check really is a frame:

- nothing comes before it except compute settings and the nonce step of a transaction signed ahead of time, neither of which moves money
- the last instruction is this wallet's `end`
- every account the instructions in between can change has been shown to it

So a transaction can't keep `begin` and drop `end`, add a payment after `end`, or hide an account from the check. The SDK's `withCheck` builds the frame from a list of instructions ([packages/sdk/src/check.ts](../../packages/sdk/src/check.ts)).

## What it refuses

| The owner would see | On chain |
|---|---|
| "This would send more than your limit for the week" | SOL that left the wallet is counted against `sol_limit`, each token against its own limit, per period (`OverLimit`) |
| "This token has no limit, so it can't leave" | A token (or NFT) with no limit set can't leave in a checked transaction (`NoLimitForToken`) |
| "This would let someone else spend your tokens" | A new delegate on one of the wallet's token accounts, or a larger amount for one already there (`DelegateAdded`) |
| "This would give your token account away" | A token account's owner or close authority changed (`ControlHandedOver`) |
| "This would hand your wallet to a program" | The wallet account assigned to a program or given data (`ControlHandedOver`) |
| "That address only looks like your friend's" | An address the transaction can pay begins or ends like a saved contact and is a different address (`LookalikeContact`) |

What counts as leaving:

- **SOL** is the wallet's own, plus what sits in the wallet's token accounts that the transaction can change: the small deposit each one keeps, and for wrapped SOL the balance itself. Closing a token account to someone else counts. Closing it back to the wallet doesn't.
- **SOL in a token account that someone else can close counts as theirs.** Whoever can close an account takes all the SOL in it. A token account handed to the wallet keeps the close authority its maker gave it, so SOL moved into one with someone else's close authority counts as leaving.
- **Money moved where someone else may spend it counts as leaving.** A delegate the wallet approved earlier can take tokens from that account without the wallet signing. Tokens or wrapped SOL moved into such an account count as leaving, up to what the delegate may take. Wrapped SOL is counted by the account's lamports, whether or not they have been synced.
- **Tokens** are added up by token across the wallet's accounts. Moving a token between two of the wallet's existing accounts is not an outflow.
- A swap counts as the token sold leaving. What comes back is not set against it.
- SOL a program takes while it runs, such as the deposit for a new token account, counts.

The transaction fee is taken before `begin` runs, and Solana takes it even from a transaction the check refuses, so the program can't limit it. `withCheck` limits it before the wallet signs. It refuses to wrap a transaction whose priority fee (the compute-unit price times the compute-unit limit) could be more than the SOL the wallet's rules let leave this period. An app can pass a lower cap of its own as `maxPriorityFee`. Compute settings count wherever they sit in the transaction, and with no limit set each instruction is counted at the 200,000 units a program gets. The base fee, 5,000 lamports a signature, is not counted.

Lookalikes use the same marks as the allowance's payee list: the first four and last four characters of an address as wallets show it, plus eight bytes from the middle of the key. The check looks at every account the transaction can change and, for a token account that belongs to someone else, at that owner.

## What it leaves to other protections

- **A stolen key.** The check runs when the app that signs adds it. Someone holding the key can sign a transaction without it. The [allowance vault](../neuron_allowance/README.md) is the protection for that.
- **A transaction signed in an app that doesn't add the check.** The check runs inside the transaction, so the app that builds it has to add it.
- **Fees added up over many transactions.** Each transaction's priority fee is capped by `withCheck`, but fees are not recorded against the limit: a refused transaction records nothing, and Solana has already taken its fee.
- **Things it doesn't watch.** Stake accounts, positions held inside other programs, compressed NFTs and Token-2022 confidential balances.
- **A token's own powers.** A Token-2022 mint with a permanent delegate can move its tokens with no transaction from the wallet at all.
- **Payments inside the limits to a stranger.** A stranger's address is allowed. There is no list of known bad addresses. A wallet with a record has [the judge](#the-judge) ask about half or more of its SOL or of a token going to an address new to it, and nothing smaller.

## The judge

A wallet can also keep a record (`init_record`). Then the check asks one more question about each transaction: does it send half or more of the wallet's SOL, or of one of its tokens, to an address the wallet hasn't dealt with before? If it does, the transaction is refused (`JudgeAsks`) until the owner confirms it. A wallet app tries the transaction out first, reads the judge's answer in the logs, and asks the owner before anything is sent.

This is for the drain the limits let through: a wallet whose limits are generous, or a token whose limit is high. It reads facts a drainer can't change, and nothing else. The evidence is in [the transfer judge's README](../../packages/model/judge/transfers/README.md), from real drains and ordinary transactions on Solana mainnet.

**What the record keeps.** Who gained in each of the wallet's last 50 checked transactions (up to 64 addresses, the least recently seen dropped first), how much each transaction moved as a share of what the wallet held, and what has left in the last ten minutes. Transactions that passed are recorded, and no others.

**Known and new.** An address is known if it gained in one of those 50 transactions at least ten minutes ago, or if it is a saved contact. A token account counts as the wallet that owns it. The ten minutes are there because a drainer can put a small payment to itself first, in the same batch of transactions, to look known.

**Ten minutes added up.** What leaves is added up over ten minutes, as a share of what the wallet held when they began. So a drain split into smaller transactions counts as one. The ten minutes go on while outflows come less than 150 seconds apart (longer than a signed transaction stays valid), so transactions signed together can't land on both sides of a new ten minutes.

**The seven facts** it reads, each as a band: the share of SOL that left, how many tokens some left of, the largest share of one token, how many tokens were emptied, whether that is more than in any of the last 50 transactions, how many transactions the record holds, and whether a new address gains. The `Judged` event carries them, with the answer, in every judged transaction, refused ones too.

**Two sets of answers**, chosen per wallet by the rules' authority (`set_record_mode`):

| | Drains asked about, as sent | Drains stopped, against a drainer who knows the answers | Ordinary transactions asked about, 2024 wallets | Ordinary, recent wallets |
|---|---|---|---|---|
| Strict (the default): half or more of something to a new address | 96.5% | 100% | 8.5% to 13.6% | 25.4% to 40.1% |
| Fewer asks: the transfer judge's answers for all 13,824 inputs | 98.2% | 30.8% | 4.2% to 11.0% | 13.2% to 24.8% |

The answers are public, so the second column is what counts. A drainer who reads the strict answers can't get half of anything to a new address without the owner being asked. Against the judge's table, a drainer who splits the drain per asset, takes 50-90% instead of everything, or leaves one unit of a token behind gets 69% of drains through. The ordinary figures run from each transaction alone to every outflow of the last ten minutes added up. The recent wallets are asked more because they buy and sell new tokens through pools new to them: selling all of a token through a new pool looks the same as a drain. The check doesn't know prices, so it can't tell the two apart.

**Confirming.** The confirmed transaction starts with `begin_confirmed` in place of `begin` (`withCheck(..., { confirmed: true })`). When the rules' authority is a second key, that key signs too (`NotAuthority` otherwise), so someone holding the wallet's key alone can't confirm past the judge. The owner has then seen what left, so the ten minutes start again after a confirmed transaction.

**It can't be left out.** Both steps always take the record's address, whether or not the wallet keeps one, and `begin` works it out from the wallet. If a record is there, it is read. A wallet with a record can't sign transactions ahead of time (`NonceWithRecord`): with a durable nonce a drainer could send them hours apart, past the ten minutes. The two steps must be shown the same accounts in the same order (`ShownChanged`), because gains are read against what `begin` wrote down.

**What it doesn't stop.** A drainer taking less than half at a time: that is the limits' job. Value parked on the drainer's behalf in a program the wallet already uses (no such drain is in the data). And a new record knows no one but the saved contacts, so at first it asks about every payment of half or more to anyone else.

## Accounts

| Account | Seeds | Purpose |
|---|---|---|
| `WalletRules` | `["rules", wallet]` | The limits, what has been spent this period, the contacts' marks, and what one transaction looked like when its check began. 2,758 bytes |
| `WalletRecord` | `["record", wallet]` | For [the judge](#the-judge): which answers apply, who gained in the last 50 transactions, how much each moved, the last ten minutes, and what the accounts shown held when the check began. 5,050 bytes |

The deposit for a rules account is about 0.02 SOL at Solana's standard rate, and `close_rules` gives it back. A record's is about 0.036 SOL, and `close_record` gives it back.

## Instructions

| Instruction | Signer | Notes |
|---|---|---|
| `init_rules(authority, period_seconds, sol_limit)` | wallet (+ payer for the deposit) | `authority` is who may change the rules afterwards: the wallet itself, or a second key kept apart from it. |
| `set_limits(period_seconds, sol_limit)` | authority | What was already spent this period keeps counting. |
| `set_token_limit(mint, limit)` | authority | `None` removes the limit, and the token can no longer leave. At most 8 tokens. |
| `add_contact(address)` / `remove_contact(address)` | authority | At most 32. |
| `set_authority(key)` / `close_rules` | authority | |
| `init_record(mode)` | wallet (+ payer for the deposit) | Starts the judge. `mode`: 0 strict, 1 fewer asks. |
| `set_record_mode(mode)` / `close_record` | authority | So the wallet's key alone can't make the judge ask less. |
| `begin` | wallet | First step. Takes the record's address, then every account the rest of the transaction can change as extra accounts. At most 12 of them can be the wallet's token accounts, and with a record at most 64 in all. |
| `begin_confirmed` | wallet (+ authority, if another key) | `begin` for a transaction the owner confirmed after the judge asked. |
| `end` | none | Last step, with the same accounts. |

## Cost

Measured on a local validator with `scripts/check-cost.ts`, both steps together, to the nearest hundred:

| Transaction | No contacts | 1 contact | 32 contacts |
|---|---|---|---|
| One SOL payment | 13,700 | 16,000 | 23,900 |
| One token payment | 16,500 | 23,200 | 32,200 |
| Twelve token payments to twelve addresses | 31,400 | 84,600 | 105,800 |

With a record, empty and then full (64 addresses):

| Transaction | No contacts | 1 contact | 32 contacts |
|---|---|---|---|
| One SOL payment | 18,200 / 45,900 | 22,600 / 47,200 | 29,300 / 53,900 |
| One token payment | 22,800 / 49,900 | 31,500 / 55,600 | 39,300 / 63,400 |
| Twelve token payments to twelve addresses | 47,400 / 89,600 | 124,700 / 163,800 | 147,700 / 186,900 |

These are compute units, with the regular build. A transaction's base fee doesn't depend on them, so the check adds nothing to it. `withCheck` raises a transaction's own compute limit by 30,000 units plus 8,000 for each account shown, and with a record by 60,000 plus 3,000 for each account more. `begin` works out the record's address from the wallet, which takes 1,500 units a try and a different number of tries for each wallet, so the same transaction from two wallets can differ by a few thousand units. Without a record that costs about 2,000 units more than before the judge was added.

The newer-format build, the one devnet takes, uses less. Before the judge was added, the test that sends twelve payments from a wallet with 32 contacts used about 158,000 units in all with the regular build and about 99,000 with the newer one.

## Decisions worth knowing

1. **A token with no limit can't leave.** A drainer takes whatever is worth most, and that is often a token the owner never thought to set a rule for.
2. **Rules can't change inside a checked transaction.** Every rule change is refused between `begin` and `end` (`RulesLocked`), so a transaction can't raise the limit and then spend it. That holds for a program calling this one too.
3. **The rules can have their own key.** With `authority` set to a second key, the wallet's key alone can't loosen the rules. When `authority` is the wallet itself, the wallet's own key can, in a transaction of its own.
4. **Both steps must be named by the transaction itself.** Another program can't call `begin` or `end` on the wallet's behalf (`NotTopLevel`).
5. **Taking a delegate off is allowed.** So is lowering what one may spend. Adding to someone else's reach is what is refused.
6. **A lookalike is refused even inside the limits.** A payment to the contact itself or to a stranger goes through.
7. **Periods stay aligned.** A weekly limit always resets on the same weekday, even after idle weeks.
8. **A separate program from the vault.** `neuron_allowance` holds money. This program holds none, so it can change without touching the one that does.
9. **The judge's answers are a fixed table, and strict is the default.** Anyone can read them on chain, so they have to hold against a drainer who has. The strict answers do; the trained judge's table asks less often and doesn't (see [The judge](#the-judge)).
10. **The judge reads what a drainer can't choose, and nothing else.** Which programs a transaction calls, who pays the fee and how many recipients it has are all the drainer's to set, and a judge that read them was fooled by changing one ([the evidence](../../packages/model/judge/transfers/README.md#the-judge-and-what-the-test-found)).

## On devnet

The program is on Solana's test network since 2026-12-08 (slot 530757646) at [`7ih4Mk7A2waGDDDCLMhBRVW3qv4pBqMybYzYiTfoXzsN`](https://explorer.solana.com/address/7ih4Mk7A2waGDDDCLMhBRVW3qv4pBqMybYzYiTfoXzsN?cluster=devnet). It was upgraded twice on 2026-12-09. The first upgrade (slot 531224383, [transaction](https://explorer.solana.com/tx/3xXA4LU9joWxFLRF5P8qWxBBQf8DPF8WczqYgCX6WUXFCbnjRH8A7FsVqAwc8qUjjZQP6u6Vh1G2fCUawc7Nt35B?cluster=devnet)) made SOL moved into a token account someone else can close count as leaving. The second (slot 531273218, [transaction](https://explorer.solana.com/tx/3rdyK1HTf3jBb1o3EWZUH394UQmXk9FX4em77PeVoCjkXje7mLi16W3HeVZuwpYbmEQMD4Ck75uRqB4QhbniD5Qm?cluster=devnet)) did the same for money moved where someone else may spend it. After those two, the file on chain was 246,032 bytes with SHA-256 `76e8a903aa808989b581c4cb6d2d1f6894767dfefc9f143f54491f2a42f2e604`, built from commit `43972b2`. A third upgrade on 2026-12-16 added [the judge](#the-judge-on-devnet). The key that deployed it (`7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot`) can upgrade it. It has no mainnet deployment.

`npx ts-node scripts/check-demo.ts --cluster devnet` made two ordinary wallets there on 2026-12-08, before the upgrade, each with 0.1 SOL and $500 of test dollars. [`9Z8LewkoVJ4fVkghGmuw6T6gcugJfB6X4WjZHcGUQLno`](https://explorer.solana.com/address/9Z8LewkoVJ4fVkghGmuw6T6gcugJfB6X4WjZHcGUQLno?cluster=devnet) [saved rules](https://explorer.solana.com/tx/5fQApQqzs4xMGQQGQBBKnBfp4mBh2sj4zRvbBtYX2CgUTcSSY6gSTeuKwUaqzK3QTa4ZNbJ9Za6tz77NhYNNXj6d?cluster=devnet) (0.02 SOL and $100 may leave a week, one saved contact) and sent its transactions with the check around them. [`3RMmLPUUBtyo1KtEmpJ5rLu66F7onFDub2RmRGV6SiYr`](https://explorer.solana.com/address/3RMmLPUUBtyo1KtEmpJ5rLu66F7onFDub2RmRGV6SiYr?cluster=devnet) has no rules. Both were asked to sign the same five transactions:

| Asked to sign | The wallet with the check | The wallet without |
|---|---|---|
| $20 to the saved contact | [paid](https://explorer.solana.com/tx/64MeUS2fDXmhRBJt5apVT8QjnWHBjS7AXY4docLQjbmtgStiVAnGZMRk9KveREwivQ17zm4TtY1M5F8yip48HiUR?cluster=devnet) | [paid](https://explorer.solana.com/tx/59ZXzA9bXHykmCxBLJc8CX59CMiMqvNxAdPoXaCM42kJJdeNSfZ6NDu4R7FafVppFxZGtcyNJHKcECn4WPZvkuCx?cluster=devnet) |
| $20 to an address made to end like the contact's (`F87T…9gaV` for `FAkB…9gaV`) | [refused](https://explorer.solana.com/tx/4aZgJkA2sL4iAGUC49EaRsAZeXiPAQrDweMo1rceB2Dyz1MjDugA2arUX5R2xEMVBsYCvWQE4HLDRzuZXcv4eMh?cluster=devnet) (`LookalikeContact`) | [paid](https://explorer.solana.com/tx/oHYsS277ox3bzFsaMXQihaywexXu4pvJcWv8UBf9jsS6JSrfCKGDeRoChyHRQnQMwFebBSY3M9hVwmaS7YvDv5U?cluster=devnet) |
| A permission for a stranger to spend its dollars | [refused](https://explorer.solana.com/tx/2BUzwzGjEiZSNBFjgjrojR95suU5LLYk5bzMqNU6WscX7n5wia3FVCSwkLWdad5oKkMnEFhF9i3nfWLq9tHBVwCz?cluster=devnet) (`DelegateAdded`) | [granted](https://explorer.solana.com/tx/36XSvWcjnx2RRhUTsciWsXqGypRCuPbcJDDVgnnQbVBxF91gfj5y2YPD2vSBvdNWdmSqVYiwxUy6CApbowcunK4h?cluster=devnet), and the stranger later [took $200](https://explorer.solana.com/tx/4aTBCFCQda8v9ErbV5b3fsZtGHRZkbMzJjBJ7MrPXDUqo4XSqLEvUaceqRa4LDwV1QsUk37x7mms4fie9Qf6DiaK?cluster=devnet) with no signature from the wallet |
| $150 to a stranger, over $100 a week | [refused](https://explorer.solana.com/tx/jhh59chHgCqJ4gEc35CVveuohH8n5Mpu1RYrDSvJBxDPrzMbZz1bmW2fXmBYa9qaqREHEqXNrLRaJiM9VUBk5hu?cluster=devnet) (`OverLimit`) | [paid](https://explorer.solana.com/tx/2oP2idydqocaYo6nt6JSwqPxCu2YVLigQ4qZ5MDY4YcuhX4vv76bKonaciMtKNVBfCFHgRHfF7jX49xD5ZtN1tCi?cluster=devnet) |
| A drainer's transaction: the token account handed over, and nearly all the SOL | [refused](https://explorer.solana.com/tx/2a5AWCNtKf7KH7zznRwynVf87DomdxmmESUhRMUBUeNHb1tXNuAsNUzQN8RT3yf3APuGLWz6szHM2xZjRK2su8WQ?cluster=devnet) (`ControlHandedOver`) | [emptied](https://explorer.solana.com/tx/3g3yGp67EY8YePZmieJLeppzX8cUmWotvTk1j9FfCVfkKBkzUuh4AALhhKRuz8wibtm1zjaHQsvvJrbRFrAAX7Y9?cluster=devnet) |

Afterwards the wallet with the check held its 0.1 SOL (less five fees) and $480. The other held 0.001 SOL and no dollars. The stranger's [attempt to take $200](https://explorer.solana.com/tx/3Px83jaGdmHxPBV1KDF9RxHrWznPBpcEqVVpNF5cQWUnx3kQFVHAFHemeE4Ub1tS4KvfWhZSaW9i2JTvCJhYrJhy?cluster=devnet) from the checked wallet failed, because it was never given the permission.

On the first payment the check added 19,106 compute units and nothing to the fee. The rules account's deposit on devnet was 0.0074 SOL. The script sends each transaction without trying it out first, which is why the refusals are recorded on chain. A wallet app would try a transaction out and show the refusal before anything is sent.

The build for devnet is the newer program format, made as [neuron_allowance's README](../neuron_allowance/README.md#building-for-devnet) describes, with this program's file names. Before each deploy the tests ran against that exact build on a 4.4.2 local validator with devnet's features: all 19 on 2026-12-08, then all 20 before the first upgrade and all 22 before the second, each after the same upgrade was rehearsed there. Each new file was larger than the space devnet held for the program, so each upgrade first extended it by 10,240 bytes (`solana program extend`) in a transaction of its own.

### The judge on devnet

A third upgrade on 2026-12-16 (slot 533708018, [transaction](https://explorer.solana.com/tx/48PXHPKRSpYsCu8bJpabQqiCKECMBnMvf5JYhUzGtRg8HSATBw59j6TUobZcF9KtbcKoN3koGEEFUm9jVZYC2RBj?cluster=devnet)) added the judge. The file on chain is now 317,328 bytes with SHA-256 `05d004e79ef31037aca07f57068dcbc16a6950a2ac3f6b92f5979c0874a77f1d`, built from commit `7a8c067`. Rules accounts made before it keep working: a wallet without a record is checked as before.

`npx ts-node scripts/check-judge-demo.ts --cluster devnet` made two wallets there the same day, each with 0.1 SOL, $500 of test dollars, the same generous limits (1 SOL and $1,000 a week) and one saved contact. One of them, [`DR321WDh…buF1T`](https://explorer.solana.com/address/DR321WDhKLPPkG8CNoE3H2X1LdqvFJBtMwhoh2BbuF1T?cluster=devnet), keeps a [record](https://explorer.solana.com/address/HPkv4rXxMpMvXfMGjRhJaDi7SSwky4BaAEhddk7EppNQ?cluster=devnet) ([rules and record](https://explorer.solana.com/tx/2qTmQAnoSJJNt6XcTJWMtoLHGoRwxPATMPFsGMMiTzKf8MMgysQZdnmgR4tFXAYc6YNWRbAV6KxceHRUchuHxwkV?cluster=devnet)). [`DTBE9ZYE…yZBKf`](https://explorer.solana.com/address/DTBE9ZYE6579oQDcgmTLktHFBiwJ4izSJbkHGeKKBZNf?cluster=devnet) has the limits only ([rules](https://explorer.solana.com/tx/3rREUMcbqJixVMbdhaaAHs9yoBHCddUPvib7Ehg2BfZbZns3dbVAyvj9fT7swm986d6QakQFhNR62VJs93QvtjqX?cluster=devnet)).

| Asked to sign | With the judge | Limits only |
|---|---|---|
| 0.005 SOL to a shop it hasn't paid before | [paid](https://explorer.solana.com/tx/2g69mL9n8B41TUskgiL3Bh64rW9NLFxpJPPzw4gqc9u9EC82iUji9zLpDL3qqyLkxM5enTMeKHsnp4ruP9SFz78z?cluster=devnet) | [paid](https://explorer.solana.com/tx/1VE2bgJAG8HeMAHFWGbXFzwz956MCcaz4rYDNeF7SbijX9YGBTU8xPyjExcUoE2UZGouXT5Fkn2CsXcgdpnP6F1?cluster=devnet) |
| 0.06 SOL, most of its SOL, to an address it hasn't paid before | [refused](https://explorer.solana.com/tx/4jMWCHS8y5STEYypGYg8fX4xwkLYc2WxrRw3w5DA4RaCwxcJhn53ghTaF8974o5TZkaKra3osRgqAGC3SVBunKa6?cluster=devnet) (`JudgeAsks`) | [paid](https://explorer.solana.com/tx/79GALFGDEudHNKgof1Pv2HgyqhbrJz82F7EJ9u5ECTrArryyDCdrGcPm2m8JdZn5D4m9aQnAaY6aUqgxhwu79wv?cluster=devnet) |
| The same, confirmed by the owner (`begin_confirmed`) | [paid](https://explorer.solana.com/tx/JUpD6SvDvas9sb9ARk8dEMb84gkmz81FQdb6R7U1nv8VvaVSLMyDGg6mGQKXMMZRo9aKsNvZpjp8ZHypy4FAJkw?cluster=devnet) | |
| $150 to an address it hasn't paid before | [paid](https://explorer.solana.com/tx/TporxWYxCBQqMgFRXJNbqAzeFnXYpiLF6TcXHRhVWmmpULGupFJDff9DVSCrkGm4nVm75SAbmzC3AK9vmAbSfGT?cluster=devnet) | [paid](https://explorer.solana.com/tx/3wyxHQoKjcxcBjQYG2jjBuiy4Rqqp9hHNhVUBf5qh8E9JmcEh9urhbyEf8SiY1M3MMboG6ZoAcAqcRMFjcvJRAzb?cluster=devnet) |
| $150 more to it, seconds later | [refused](https://explorer.solana.com/tx/4G17J2zh8QJT9vadbaPZwLbD2Y7Ha2eetdpmpV3hRjknAcCyVGogQ3CSBuDdQW1WYTCoimXP2QY5Uwbn7AQRbHQa?cluster=devnet) (`JudgeAsks`: 60% of its dollars in ten minutes) | [paid](https://explorer.solana.com/tx/56fbLHpv85Wzz9FE9oimTje2UU9pVXUfqdiiY6vsz8S8gM7JpxPGA97tXATPvDmH4AaN7wyfkfTkP6nMtbnbEW45?cluster=devnet) |
| $200 to the saved contact | [paid](https://explorer.solana.com/tx/33JxgWoWvM8uacbYAveGvNRtm8AJLjfd6E3eZjatjnSmNtQwHVA266SoGqnusQoc66csqATn9wn7VU9saHscTffE?cluster=devnet) | [paid](https://explorer.solana.com/tx/2Vm84p4whkmGhG3URimAnbUYByeHkCma4XMzfHa9hudzhCmhKWuSyerkgCru9ZQxem1k7P24dw3RV5LZgcG7ckC6?cluster=devnet) |

Afterwards the wallet with the judge held $150 and the other none. Every transaction's logs carry the judge's reading (the `Judged` event). The run cost the payer 0.2318 SOL, and the upgrade 0.185 SOL, most of it the deposit for the larger file.

Before the upgrade, the exact steps (extend by 71,296 bytes, write the file to a buffer and compare it, upgrade from the buffer, compare the program) were rehearsed on a 4.4.2 local validator with devnet's features, starting from devnet's own file. All 35 check tests, the ten-minute one and the script passed there. The rehearsal found that a confirmed payment counted in the ten-minute total, so every payment to a new address in the next ten minutes was asked about. That was fixed (`7a8c067`) before the upgrade.

## Tests and scripts

- `cargo test -p neuron_check --lib`: addresses written as wallets show them (compared with Solana's own on 2,000 keys), the marks, reading token accounts and the instructions sysvar, periods, and the judge's bands, answers and record.
- `tests/neuron_check.ts` (22 tests) on a local validator: what goes through, what is refused, and that the frame can't be bent. One test sends the same drainer's transaction from two wallets, and the one without the check is emptied while the other keeps its money. It covers Token-2022 accounts, wrapped SOL and transactions that name accounts through a lookup table.
- `tests/neuron_check_judge.ts` (13 tests, and one more that waits ten minutes, run with `NEURON_CHECK_SLOW=1`): what the judge lets through and asks about, confirming, both sets of answers, a drain split in two, and that the judge can't be left out.
- `npx ts-node scripts/check-cost.ts` measures the compute in [Cost](#cost).
- `npx ts-node scripts/check-judge-demo.ts` asks two wallets with the same generous limits, one with a record, to sign the same six transactions.
- `npx ts-node scripts/check-demo.ts` asks two wallets that hold the same money to sign the same five transactions, one of them with the check.

The code refuses another program calling `begin` or `end` (`NotTopLevel`), and changing the rules from inside a checked transaction. Testing those two on chain takes a helper program.

## Build

`anchor build -p neuron_check`, then `npm run sync-idl`. A deploy to devnet needs the newer program format (see [On devnet](#on-devnet)).
