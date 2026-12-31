# Transfer judge

The transfer judge guards ordinary Solana wallets against drainers, inside the transaction they sign. This folder is the evidence behind the [wallet check's judge](../../../../programs/neuron_check/README.md#the-judge): real drains and real ordinary transactions from Solana mainnet, and what a model could learn from them.

People's own wallets give no reason for a payment, so this judge reads what a transaction does. A model earns its place here when real attacks teach it something plain rules miss, so the examples came first.

## Where the examples come from

No open, labelled set of Solana drains turned up. The drains here start from drainer addresses named in public reports ([seeds.json](seeds.json)). Four of the seven families come from a web search's summaries of write-ups, a weaker source than the write-ups themselves.

A transaction counts as a drain when a signer lost at least half of something, to three addresses at most, and one of them was a drainer's. A looser rule counted spam as drains. The exact rule is in `collect.ts`.

Ordinary transactions come from wallets that paid for one transaction in a sampled block, because busier ones are bots.

## The judge, and what the test found

**A judge that reads everything can be fooled.** The first one caught 85.7% of the drains of a family it had never seen. But most of what it read costs a drainer nothing to change: which programs are called, who pays the fee, how many recipients there are. Changed in the way that suits the drainer best, every drain got past it, 82.5% of them after changing one fact.

**A judge that reads what a drainer can't choose, and nothing else, holds.** Those are seven facts: how much of the wallet leaves, whether that is more than before, and whether it goes to an address new to the wallet's last 50 transactions. The table holds out one drain family at a time, and counts an address as known once it has gained in two of the wallet's transactions:

| | Drains caught | Once disguised | Ordinary asked about, 2024 | Ordinary, recent |
|---|---|---|---|---|
| Judge, the seven facts | 96.4% | 96.4% | 4.4% | 11.1% |
| Rule: half or more of something goes to a new address | 99.0% | 99.0% | 8.0% | 19.6% |

Seven facts have 13,824 possible inputs, so the judge's answers fit in a small table that the check reads inside the transaction.

## Against a drainer who knows the answers

Anyone can read that table on chain. A drainer can then take one thing at a time, take 50-90% and not everything, or leave one unit of a token behind. `attack.py` tries every combination, and counts a drain as stopped when every one of them is asked about. Here an address is known ten minutes after it first gained, as in the check program:

| | Drains asked about, as sent | Stopped, against a drainer who knows the answers | Ordinary asked about, 2024 | Ordinary, recent |
|---|---|---|---|---|
| The judge's table ("fewer asks") | 98.2% | 30.8% | 4.2% to 11.0% | 13.2% to 24.8% |
| The rule ("strict") | 96.5% | 100% | 8.5% to 13.6% | 25.4% to 40.1% |

So the check program uses the rule by default and offers the table as a choice. The ordinary figures run from each transaction alone to everything that left in ten minutes added up. Recent wallets are asked more often because they trade new tokens through pools new to them.

Neither covers a drainer who takes less than half at a time, value parked in a program on the drainer's behalf (no such drain is in the data), or a wallet whose record is empty.

## Make it again

In this order. The transactions land in `data/`, which git ignores. Anyone can read them again from mainnet.

```bash
export HELIUS_API_KEY=…
cd "$(git rev-parse --show-toplevel)"
T=packages/model/judge/transfers
node $T/collect.ts drains --cap 3000
node $T/collect.ts normal --blocks 12 --wallets 600 --per 8    # --from-slot, --to-slot and --tag 2024 for the older set
RPS=6 node $T/collect.ts history
node $T/facts.ts
python3 $T/train.py                                            # the first judge
python3 $T/train.py --history 2x --no-final --kinds judge/fixed,trees/fixed,rule/-
python3 $T/train.py --history 2x --no-scorecard                # the final model and its table
python3 $T/table.py                                            # the table, into the check program (--check compares and writes nothing)
python3 $T/attack.py                                           # add --table rule for the strict answers
```

The scores of every kind that was tried are in the `scorecard*.json` files here. `table.py` prints the hashes of the model, its vocabulary and the table, so anyone can compare theirs.

## Address poisoning

How common fake addresses are, measured before the [wallet check-up](../../../../apps/checkup/README.md) was built (2026-12-16), on the last 500 transactions of 1,055 ordinary wallets:

- 15.2% had been sent dust by an address made to look like one they really paid. None had paid a fake.
- 753 of the 768 fakes arrived within ten minutes of a real transfer.
- They are no accident. Compared with another wallet's real addresses, the same senders matched 5 times at one end and never at both.
- These wallets are busy, many of them bots, and 500 transactions are about a day of activity or less. So this is no share over a wallet's life, and no loss rate can be read from it.

```bash
node packages/model/judge/transfers/poisoning.ts read      # about 53,000 Helius credits
node packages/model/judge/transfers/poisoning.ts report    # data/poisoning.json
node packages/model/judge/transfers/poisoning.ts show 20   # cases to check by hand
```
