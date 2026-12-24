# neuron_allowance

Lets an AI assistant pay its own way on Solana while its owner stays in control. The program holds the USDC an owner lets the assistant spend, and pays inside the owner's rules and nowhere else.

The assistant pays with its own session key. The owner sets a limit per period, an amount to be asked about first, an optional list of payees, and Pause. Anything outside the rules becomes a request that the owner approves or cancels. An owner can also name a judge, a small model on chain ([the spend judge](../../packages/model/judge/README.md)) that reads each request first and answers approve, ask or block.

Every instruction, account and error is in the [programs reference](../../apps/site/docs/programs.html). The client is in [packages/sdk](../../packages/sdk/README.md).

## What it promises

- **A payment the owner approved doesn't use up the period's limit.** The limit is what the assistant may spend without asking.
- **A rule change never gives spent money back.** What was spent this period keeps counting, also when the period's length changes. Periods stay aligned, so a weekly limit always resets on the same weekday.
- **Pause stops the assistant and nobody else.** The owner can approve, cancel, withdraw and close while it is paused.
- **Changing the session key** (`set_agent`) keeps the allowance and stops the old key at once. Requests the old key made can't be approved any more.
- **An address that begins or ends like a listed payee, and is a different address, is refused.** The owner can list it on purpose. With no payees there is nothing to compare with.
- **The assistant needs no SOL.** Someone else can pay the fees and deposits.

## With a judge

- The program asks the judge, not the assistant. It writes the facts into the prompt and owns the session, and the assistant's words can't spell a fact or a verdict. Anyone can send the steps that run the model.
- **Block** closes the request. **Ask** leaves it for the owner. **Approve** pays inside the period's limit. It waits for the owner if a rule stands in the way or the rules changed since the judge was asked.
- So a fooled judge can release no more than the owner already allowed. A dishonest assistant can write innocent words, and then the limit, the payee list and Pause are what hold.
- Every request goes through the judge, so one it blocked can't be sent around it. Payments at or under the ask-first amount don't go to it.

## Must not

- Take a Token-2022 mint. Its extensions could lock the vault, change amounts or move money outside the rules.
- Close while a payee or a request is left. The same `agent_id` made again would find them.
- Report a payment in the logs alone. Solana cuts long logs, so a stolen key could hide a payment. The events are instruction data instead, which `cpiEventsOf` in the SDK reads.

## On devnet

It is on Solana's test network at [`2ijbmFkxMRdwUYygdGfRwWW82zn3jjVbmZPHHsQbgKuh`](https://explorer.solana.com/address/2ijbmFkxMRdwUYygdGfRwWW82zn3jjVbmZPHHsQbgKuh?cluster=devnet) since 2026-12-07, and has no mainnet deployment. The file there since the upgrade of 2026-12-09 was built from commit `43972b2` (480,912 bytes, SHA-256 `047ee1217f50c09270023b8a75d17acfc9d969073b8da7009bb7b95b6f236bec`). The key that deployed it, `7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot`, can upgrade it.

`npx ts-node scripts/guard-demo.ts --cluster devnet --judge 2fEkYsqCJ86sJ9jxNbfAyW3LojwpSGENm8KaDkWewYUC` makes six payments there, one for each way a payment can go. That address is [the judge on devnet](https://explorer.solana.com/address/2fEkYsqCJ86sJ9jxNbfAyW3LojwpSGENm8KaDkWewYUC?cluster=devnet). The payments of 2026-12-07 are on the allowance [`C89eQouzKbc4q5c3r9ZMy8xXKkhDUm9VsyeBUfpKLoTV`](https://explorer.solana.com/address/C89eQouzKbc4q5c3r9ZMy8xXKkhDUm9VsyeBUfpKLoTV?cluster=devnet).

### Building for devnet

Devnet, testnet and mainnet take a deploy or an upgrade in the newer program format, sBPFv3, and refuse the older one. `anchor build` with Solana CLI 3.0 makes the older one, and a deploy of that is refused at its last step with "invalid account data for instruction". Use Solana CLI 4.3 or newer (4.4.2 was used):

```bash
cargo build-sbf --arch v3 --manifest-path programs/neuron_allowance/Cargo.toml --sbf-out-dir target/deploy-v3
solana program deploy target/deploy-v3/neuron_allowance.so --program-id target/deploy/neuron_allowance-keypair.json --url devnet --keypair <the deployer's key>
```

- The build writes a new keypair beside the program file. Delete it: the program's address comes from `target/deploy/neuron_allowance-keypair.json`.
- A file bigger than the space the network holds for the program needs that space extended first, by at least 10,240 bytes (`solana program extend`), in a transaction of its own.
- Test that exact file before deploying it. Start a `solana-test-validator` of 4.3 or newer with `--upgradeable-program <the program's address> <the .so file> <authority>` and the model program with `--bpf-program`, and run the tests against it.

## Tests

`cargo test -p neuron_allowance --lib`, and `anchor test` for the ones on a local validator, which need [the model built first](../../tests/README.md#what-may-surprise-you).

If you refresh the lock file, run `CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback cargo update`, then `cargo update -p blake3 --precise 1.8.2`. Solana's build tools have Cargo 1.84, which can't build the newer `blake3`.

## Next

- A fee on payments.
- Letting the assistant call other programs, such as swaps.
- More than one token per allowance.
- Rules in percentages.
