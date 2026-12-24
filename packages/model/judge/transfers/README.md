# Transfer judge: real examples

The transfer judge guards ordinary Solana wallets against drainers, inside the transaction they
sign. The [spend judge](../README.md) reads an AI assistant's reason for a payment. People's own
wallets don't come with a reason, so this judge reads what a transaction does. This folder is
the evidence behind it: real drains and real ordinary transactions
from Solana mainnet, turned into the facts the [check program](../../../../programs/neuron_check/README.md)
can see inside a transaction.

A model earns its place here when real attacks teach it something plain rules miss.
Trained on rules we wrote, it would learn those rules and nothing else, and plain code does
that better. So the examples come first, and the model waits for them.

## Where the drains come from

No open, labelled set of Solana drain transactions turned up. The SolPhishHunter paper
([arXiv 2505.04094](https://arxiv.org/abs/2505.04094)) built one, SolPhishDataset, but gives no
link to it. So `collect.cjs` starts from drainer addresses named in public reports
([seeds.json](seeds.json)) and reads their history on mainnet:

| Family | Source | Addresses |
|---|---|---|
| clinksink | Mandiant, January 2024: a drainer-as-a-service, the operator taking a cut of each drain | 2 operators, 41 affiliates |
| solphish-stmt | SolPhishHunter: its most active "many transfers in one transaction" account | 1 |
| solphish-lookalike | SolPhishHunter: addresses made to look like system accounts | 2 |
| riddance, ai-drainer, gta6, padre | named in a web search's summaries of security write-ups, a weaker source than the write-ups themselves | 1 each |

A transaction counts as a drain when one of its signers, not a drainer address itself:

- lost at least half of something it held: its SOL (at least 0.0001 SOL), or a token;
- and what it lost went to three addresses at most;
- and either one of them is a drainer address that isn't an operator, or an operator took a
  cut while someone else took the rest, the way a drainer-as-a-service splits a drain.

The first, looser version of this rule counted spam as drains (one lamport sent to nineteen
addresses at once, the operator among them), the drainer's own wallets paying the operator,
and small token gifts, all checked by hand. Each condition above removes one of those.

## Ordinary transactions

From blocks spread over the last week (or, with `--from-slot` and `--to-slot`, over a past
range: `--tag 2024` writes `normal-2024.jsonl`), `collect.cjs normal` takes wallets that paid for one
transaction in a block (busier ones are bots), skips any with 100 transactions inside a day,
and keeps up to eight recent transactions each wallet signed and paid for, never one that paid
a drainer address.

## The facts

`facts.cjs` describes each transaction from the protected wallet's side, using what the
check program can work out on chain and nothing else: its instructions, and the wallet's SOL and tokens before
and after. No history and no prices.

| Fact | Values |
|---|---|
| `sol_out` | share of the wallet's SOL that left: none, <1, 1-10, 10-50, 50-90, 90+ % |
| `got_back` | what the wallet gained: nothing, SOL, a token, or both |
| `tokens_out`, `tokens_emptied` | how many tokens left, and how many were emptied |
| `token_out_max` | the largest share of any one token that left |
| `recipients`, `fresh_recipient` | how many got what left, and whether one had no SOL before |
| `transfers` | transfers out of the wallet's accounts |
| `programs` | the programs called directly: plain (system, token, settings), app (well-known swaps, markets, NFTs, staking) or unknown |
| `assign`, `set_authority`, `approve`, `close_to_other` | control of the wallet or a token account handed over, a spender approved, an account closed to someone else |
| `fee_paid_by_other`, `nonce` | someone else paid the fee; signed ahead of time (durable nonce) |
| `lookalike_recipient` | a recipient that looks like a system or token program's address |

```bash
HELIUS_API_KEY=… node packages/model/judge/transfers/collect.cjs drains --cap 3000
HELIUS_API_KEY=… node packages/model/judge/transfers/collect.cjs normal --blocks 12 --wallets 600 --per 8
node packages/model/judge/transfers/facts.cjs
```

The transactions are kept in `data/` (git-ignored): anyone can read them again from mainnet.

## The judge, and what the test found

`train.py` trains a judge on these facts: the [spend judge's](../README.md) architecture, about
101,000 parameters (114,798 bytes on chain), the prompt being BOS, the twelve facts below as one
piece each, then `<end>`, and the answer `<approve>` or `<ask>`. The four facts that hand
control over (`assign`, `set_authority`, `approve`, `close_to_other`) are left to the check's
fixed rules. `neuron-llm judge-verdicts` runs any judge on the integer path the program uses:
it gives the float model's answer on all 523 distinct real fact lists, and on 99.5% of 7,371
disguised ones.

Each drain family is held out in turn, with a fifth of the ordinary wallets:

| | Drains of an unseen family caught | Ordinary transactions asked about | Drains that pass once disguised |
|---|---|---|---|
| judge | 85.7% (family average 89.6%) | 5.9% | 100% |
| judge, trained on disguised drains too | 75.9% | 3.3% | 95.8% |
| boosted trees, same facts | 82.2% (75.4%) | 5.1% | 100% |
| boosted trees, disguised drains too | 74.9% | 2.9% | 93.8% |

"Disguised" means the attacker changes the facts that cost nothing to change (which programs
the transaction calls, a durable nonce, who pays the fee, how many recipients and transfers,
whether a recipient is new, a lookalike address, dust sent back) in the way that suits them
best against this exact model, which anyone can read once it is on chain. Against the first
judge, 82.5% of drains pass by changing one fact; the most common is adding a durable nonce,
which ordinary wallets use and the drains here never did.

So on these facts a public judge stops today's drains and not a drainer who reads it. Apart
from how much leaves the wallet, everything here is the attacker's choice; and how much leaves
is what the check's spending limit already rules on. A judge worth publishing needs facts the
attacker can't choose, such as the wallet's own history (whom it pays, how much it usually
moves).

## With the wallet's history

`collect.cjs history` reads, for each drain victim (once per session of drains) and each
ordinary wallet, the transactions before the ones scored (Helius's `getTransactionsForAddress`,
2,812 wallets in 4,526 calls), keeping only who gained and how much the wallet lost in each.
`facts.cjs` then works out what a record the check keeps of the wallet's own transactions
would say: its last 50 signed transactions, with drains left out as if the guard had stopped
them (those listed, and any earlier one that took half or more of something while a drainer
address gained; a smaller payment to a drainer stays in).

| Fact | Values |
|---|---|
| `new_gainers` | how many addresses that gain anything in this transaction are new to the record |
| `lost_to_new` | whether what the wallet lost went to an address new to it |
| `more_than_before` | whether the wallet loses a bigger share of its SOL, or of a token, than in any transaction in the record |
| `history` | how many transactions the record holds: 0, 1-4, 5-19, 20+ |

"New" comes in versions (`--history` in `train.py`): known once in the record (`any`), only
after 10 minutes, an hour or a day there, or only once it has gained in two of the wallet's
transactions (`2x`). With `any`, 5.3% of drains go only to addresses in the record: the
same drainer had taken less than half from the same wallet before (a median of ten hours
earlier). `2x` closes most of that.

A disguise can't change the wallet's past, or remove the drainer's own new address, so a judge
that reads those and what the wallet loses (seven facts), and nothing else, answers a disguised drain as it
answers the real one. Held out by family as above:

| | Drains caught | Once disguised | Ordinary asked, 2024 | Ordinary asked, recent |
|---|---|---|---|---|
| judge, every fact, known once in the record | 80.8% | 0% | 1.0% | 3.2% |
| judge, only the seven facts, known once in the record | 95.0% | 95.0% | 4.4% | 9.9% |
| rule: half or more of something leaves and a new address gains | 94.7% | 94.7% | 5.9% | 12.3% |
| judge, only the seven facts, known after two transactions | 96.4% | 96.4% | 4.4% | 11.1% |
| the same rule, known after two transactions | 99.0% | 99.0% | 8.0% | 19.6% |

Boosted trees on the seven facts score the same as the judge. Trained again, the judge on
every fact moved a lot (94.2% of drains caught in an earlier run); the seven-fact judge didn't
(95.2%). Without any history, asking
whenever half or more of something leaves catches every drain and asks about 30.9% of
ordinary transactions. The ordinary transactions asked about are mostly most of the wallet's
SOL sent to an address it has never paid, and a token bought or sold whole through a pool new
to it. The recent wallets trade new tokens more than the 2024 ones, so they meet more new
addresses.

What this doesn't cover: a drainer taking less than half at a time (the spending limit's job),
value parked in a known program on the drainer's behalf (no such drain is in the data), and a
wallet whose record is empty, which meets only new addresses at first.

With seven facts there are 13,824 possible inputs, so the judge's answers fit in a 1.7 KB
table the check can read inside the transaction, and anyone can run the model again to check
it. `train.py --history 2x` writes the whole table to `data/prompts.txt`: on the integer path it
gives the float model's answer on all 331 real fact lists and on 99.7% of the table.

`table.py` writes that table, in input order, to the check program
(`programs/neuron_check/src/judge_table.bin`) and prints the hashes of the model, its
tokenizer and the table, so anyone can rebuild it and compare (`--check`).

## Against a drainer who knows the answers

The disguise above changes the free facts. A drainer who reads the seven-fact table has other
moves: send one transaction per asset (the SOL, each token) in place of one for everything,
take 50-90% in place of all of it, leave one unit of a token behind so it isn't emptied, and
pay itself a little first in the same batch so its address is in the record. The check
answers the last with time: an address is known only ten minutes after it first gained, and
what leaves is added up over ten minutes. `attack.py` tries every combination of the rest on
each drain, with "known" meaning ten minutes in the record, and counts a drain as stopped when
every combination is asked about:

| | Drains asked about, as sent | Stopped, against a drainer who knows the answers | Ordinary asked, 2024 | Ordinary asked, recent |
|---|---|---|---|---|
| the judge's table | 98.2% | 30.8% | 4.2% to 11.0% | 13.2% to 24.8% |
| rule: half or more of something leaves and a new address gains | 96.5% | 100% | 8.5% to 13.6% | 25.4% to 40.1% |

The ordinary figures run from each transaction's facts alone to every outflow of the last ten
minutes added up (the token shares summed, so a ceiling). The rule stops every drain against
this drainer by construction: it can't get half of anything to a new address. So the check
program makes the rule its default ("strict") and offers the table as "fewer asks", for
a wallet's authority who chooses it knowing the trade. The program's judge is described in
[its README](../../../../programs/neuron_check/README.md#the-judge). The table was trained with
"known after two transactions" and the program counts an address known ten minutes after it
first gained, the version this test uses.

```bash
python3 packages/model/judge/transfers/table.py            # the table, into the check program
python3 packages/model/judge/transfers/attack.py           # the table against a drainer who knows it
python3 packages/model/judge/transfers/attack.py --table rule
```

```bash
HELIUS_API_KEY=… RPS=6 node packages/model/judge/transfers/collect.cjs history
node packages/model/judge/transfers/facts.cjs
python3 packages/model/judge/transfers/train.py --history 2x --no-final --kinds judge/fixed,trees/fixed,rule/-
python3 packages/model/judge/transfers/train.py --history 2x --no-scorecard   # the final model and its table
```

```bash
python3 packages/model/judge/transfers/train.py            # the scorecard (scorecard.json) and model/
cd packages/model && cargo run --release -p neuron-llm -- judge-verdicts --ckpt judge/transfers/model/judge.bin \
  --tok judge/transfers/model/judge-tok.bin --prompts judge/transfers/data/prompts.txt
```

## Address poisoning

The same ordinary wallets also measured how common address poisoning is, before the
[wallet check-up](../../../../apps/checkup/README.md) was built (2026-12-16). For each wallet,
`poisoning.cjs` read its last 500 transactions before it was sampled, those that only touch its
token accounts included, and ran the check-up's detector (`apps/site/checkup/detect.js`) on them.

| | Recent (455 wallets) | 2024 (600) | All (1,055) |
|---|---|---|---|
| Sent dust by anyone | 68.8% | 62.2% | 65.0% |
| Sent dust by a lookalike of an address they really paid | 14.3% | 15.8% | 15.2% |
| Lookalikes matching both the first and last four characters | 88 of 312 | 0 of 456 | 88 of 768 |
| Median time after the real transfer | 119 s | 50 s | 69 s |
| Wallets that paid a fake | 0 | 0 | 0 |

- 753 of the 768 lookalikes arrived within ten minutes of a real transfer.
- Each wallet's dust senders compared with another wallet's real addresses matched 5 times at
  one end and never at both, against 768 found, so the matches are no accident.
- These wallets are busy, many of them bots, and 500 transactions cover a median of 1.5 days
  (recent) or 0.4 days (2024). So the share is per about a day of activity, not over a wallet's
  life, and no loss rate can be read from it.

```bash
HELIUS_API_KEY=… node packages/model/judge/transfers/poisoning.cjs read    # about 53,000 credits
node packages/model/judge/transfers/poisoning.cjs report                     # data/poisoning.json
node packages/model/judge/transfers/poisoning.cjs show 20                    # cases to check by hand
```
