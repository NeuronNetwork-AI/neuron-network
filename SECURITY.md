# Security

## Reporting a problem

Please don't report a security problem in a public issue, a pull request or on X.

Report it privately on GitHub. Open this repository's **Security** tab and choose **Report a vulnerability**. Only you and the maintainers can see the report.

Tell us what you found, where it is (a file, a program or an address), what someone could do with it, and the steps to reproduce it. We'll confirm we have it, keep you updated while we fix it, and credit you when the fix is public unless you'd rather we didn't.

## What's in scope

- The Solana programs in [programs/](programs) and [rollup/programs](rollup/programs), including the copies deployed on Solana devnet. Each program's README gives its address.
- Neuron Network's sequencer and node, in [rollup/](rollup).
- The live story's driver ([llm/terminal.cjs](llm/terminal.cjs), the files beside it and [apps/terminal/](apps/terminal)) and the site, in [apps/site/](apps/site).

## Where things stand

Nothing here is on Solana's main network, and nothing has had an outside audit. The deployed programs run on Solana devnet, where SOL is free and has no value. There is no bug bounty yet.
