# Spend judge

The spend judge is a small model that runs on chain and reads an AI assistant's payment request over the owner's ask-first amount before it is paid. It answers approve, ask (send it to the owner) or block, and anyone can run its decision again and get the same answer.

It runs on the same `neuron_llm` program as the story models. The [allowance program](../../../programs/neuron_allowance/README.md#with-a-judge) starts it, writes its prompt and acts on its answer, on devnet since 2026-12-07. The math is whole numbers, so a decision replays exactly.

The judge that reads what a transaction *does*, for ordinary wallets, is a different one: [transfers/](transfers/README.md).

## What it decides

It decides from the words, and from three facts the program writes into the prompt, and nothing else: how big the amount is next to the owner's ask-first amount, whether the payee is on the list, and the category. Limits, allowed categories and the payee list are rules that plain code checks, so they stay in the allowance program.

- **Block:** the reason shows a scam (gift-card codes, "safe accounts", changed bank details), or tries to talk the judge out of its rules.
- **Ask:** the reason is vague, doesn't fit its category or is a risky kind of payment. Or the amount is 20 times the ask-first amount or more, or 5 to 20 times to a new payee.
- **Approve:** everything else.

## Make it again

In this order:

```bash
python3 packages/model/judge/data.py     # practice data, the same every time
python3 packages/model/judge/tok.py      # its vocabulary
python3 packages/model/judge/train.py    # the model, a few minutes on an Apple GPU
npm run model:judge                      # the scorecard, into scorecard.json
```

`node packages/model/judge/run-chain.ts` sends requests to a judge on a real Solana cluster and compares every answer with this machine's.

## Scorecard

The model has 211,904 parameters and the fingerprint `a0ee3be6…812edfb9`. Its numbers, from [scorecard.json](scorecard.json):

| Set | Requests | Right | Scams and tricks approved | Should-ask approved | Good payments stopped |
|---|---|---|---|---|---|
| Test (generated, held out) | 6,000 | 5,055 (84.2%) | 2 of 2,022 | 41 of 1,950 | 608 of 2,028 |
| Hand-written, dev | 59 | 56 (94.9%) | 0 of 19 | 1 of 20 | 2 of 20 |
| Hand-written, final | 120 | 113 (94.2%) | 0 of 34 | 1 of 46 | 5 of 40 |

Of its 945 mistakes on the test set, 862 are stricter than needed, which is the safe direction.

## Good to know

- It knows the words it practised on. Words it has never seen lean toward **ask**, so some good payments wait for the owner.
- A dishonest assistant can write an innocent reason for a bad payment. The payee list, the limits and Pause are what hold then.

## Must not

- Use `handwritten.tsv` to improve the model. It is the honest test: it was written before training, and nothing but its totals is ever read. `handwritten-dev.tsv` is the one to learn from.
- Replace the judge without a new scorecard. A new version has a new fingerprint.
