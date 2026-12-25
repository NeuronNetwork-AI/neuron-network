# Security

## Reporting a problem

Please don't report a security problem in a public issue, a pull request or on X.

Report it privately on GitHub. Open this repository's **Security** tab and choose **Report a vulnerability**. Only you and the maintainers can see the report.

Tell us what you found, where it is (a file, a program or an address), what someone could do with it, and the steps to reproduce it. We'll confirm we have it, keep you updated while we fix it, and credit you when the fix is public unless you'd rather we didn't.

## What's in scope

- The Solana programs in [programs/](programs) and [apps/chain/programs](apps/chain/programs), including the copies deployed on Solana's main network and on devnet. Each program's README gives its address.
- Neuron Network's sequencer and node, in [apps/chain/](apps/chain).
- The server behind the live site, in [apps/terminal/](apps/terminal), and the site, in [apps/site/](apps/site).

## Where things stand

The language model's program, `neuron_llm`, and its model are on Solana's main network. The program there has had no upgrade authority since 2026-12-16, so nobody can change it, and a fix would need a new address. The other programs run on Solana devnet, where SOL is free and has no value. Neuron Network is live on testnet, and testnet tokens have no value either. An outside audit comes before mainnet. There is no bug bounty.
