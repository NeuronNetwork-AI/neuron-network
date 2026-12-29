# Wallet gate

Decides which wallets may use the gated models and tools, by the NEURON they hold.

The page readers see is [apps/site/terminal](../../site/terminal). The rule and its settings are in the [deploy guide](../deploy/README.md#readers-own-terminals).

## What may surprise you

- The balance is checked here, on the server. NEURON is on Solana, so nothing on our chain enforces the gate.
- Only a wallet's own token accounts count, not tokens in a pool or locked in a contract.
- A wallet that meets the minimum in dollars keeps passing while it holds the number of tokens that was worth it that day, whatever the price does later. If it sells below that number, it is judged by the price again.
- It qualifies on the mean price of the last day, so a short spike can't buy a cheap place.
- While Solana can't be reached, an unknown balance isn't a low one, and nobody new gets in. A passing wallet that is followed live keeps its access for as long as that lasts. Any other keeps it for an hour after its balance was due to be read again.
- Lenders' wallets have their own lookups and no such hour: the [Operators side](../../../docs/outside-cards.md#linking-a-machine-to-a-wallet) keeps the last verdict until a balance is read.
- An older block's balance never replaces a newer one. That settles two providers that disagree.
- A wallet that holds none is answered 200 with `none`, not 403, because a browser writes a 403 into its console as an error.
- `WalletSignIn` is the same sign-in without the balance, for the Operators page: a wallet that holds nothing may see its own machines. It reads no balance and follows no wallet. Its passes are no use for the models, and the holders' passes are no use there. Signing in there is free, so when 20,000 passes are held, those of wallets with no machine make room before the others.
- Passes are kept by their hash, so the file opens nothing for whoever reads it.
- `tests/fixtures/` holds files as an older version wrote them. The live server has such files, so every version must read them.

## Must not

- Let a wallet in when its balance was never read.
- Print a provider's address or key, or name a wallet in the log.
