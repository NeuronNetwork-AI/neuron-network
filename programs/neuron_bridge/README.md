# neuron_bridge

Moves tokens between Solana and Neuron Network, so Solana assets can be used by apps and agents on the AI chain and come back to Solana. One program, with the same address (`3a9bnLetTB5TRzRmLW3c6tcKQ6Qcb9cU73BhaS4Qc4ji`), runs on both sides.

- **To Neuron Network:** the bridge locks the tokens in a vault on Solana, and the chain's node mints wrapped ones for them.
- **Back:** the wrapped tokens are burned. Once a checkpoint that holds the withdrawal has passed its challenge period in [neuron_settlement](../neuron_settlement/README.md), anyone can send its proof to Solana, and the vault pays the person it was meant for.

It runs on local validators, with no deploy on devnet or mainnet. Every instruction, account and error is in the [programs reference](../../apps/site/docs/programs.html), and the client is [packages/sdk/src/bridge.ts](../../packages/sdk/src/bridge.ts).

## How withdrawals are protected

Withdrawals are paid against the chain's checkpoints on Solana, which the sequencer signs, and the chain's node mints deposits. Fraud proofs, which let Solana check a checkpoint itself, are next. These bound what a wrong root could do:

- a withdrawal waits out the challenge period, and the admin can invalidate a bad checkpoint before anything is paid against it;
- each token has a cap on what may be outstanding, and the admin can pause deposits and withdrawals;
- a deposit counts once Solana has finalized it, and not before, so a fork there can't leave tokens with nothing behind them;
- both sides keep the same hash over every deposit, and the Neuron side refuses one that is out of order or doesn't fit.

## Must not

- Pay a withdrawal twice. Each one paid leaves a permanent marker.
- Change or close a withdrawal's record on Neuron Network. Later checkpoints must hold it too.
- Let the chain's own coins (its gas, and test coins from the faucet) leave. Withdrawals take tokens the bridge minted and nothing else.
- Let one person stall the deposits behind theirs. A recipient's token account is checked by its address and not its owner, so closing it or giving it away can't make a deposit fail.

## Sizes and rules

- **Challenge period.** Settlement keeps the last 8 checkpoints. Keep the period under about 7 checkpoints' time, or no withdrawal can ever be proven.
- **Size.** A proof must fit in one Solana transaction, which allows a chain of up to 262,144 accounts.
- **Deposits that stay.** Each deposit leaves a record of about 0.002 SOL, paid by the depositor, and each payout leaves one paid by whoever sends it. Closing them comes next.
- **Tokens.** Classic SPL tokens. SOL is bridged as wrapped SOL. The issuer of a token such as USDC can freeze the vault.
- Starting the bridge takes the key that can upgrade the program, on Solana. On Neuron Network it takes the `upgrade_authority` written in the chain's first block.

## Tests

`cargo test -p neuron_bridge --lib`, `tests/neuron_bridge.ts` in `anchor test`, `apps/chain/sequencer/tests/bridge.rs`, and `npm run chain:bridge-e2e`, which runs both sides with a real node.
