# tests

Tests for the Solana programs and the agent plugin. `anchor test` builds the programs, starts a local validator and runs every file here.

| File | Covers |
|---|---|
| `neuron_allowance.ts` | The allowance program: limits, ask-first requests, the payee list, Pause |
| `neuron_guard.ts` | The allowance program's two guards: lookalike addresses are refused, and the judge's answer (run for real, on the model program) pays, waits for the owner or refuses |
| `neuron_check.ts` | The check program: an ordinary wallet's limits, contacts and token accounts, checked inside its own transactions. The same drainer's transaction is sent from a wallet with the check and one without |
| `neuron_receipts.ts` | The receipts program: batch roots, the hash chain, proofs checked on chain |
| `neuron_settlement.ts` | The settlement program: checkpoints in order, the challenge window, pausing, rewinding past a bad checkpoint |
| `neuron_bridge.ts` | The bridge on both sides: deposits and caps on Solana, relaying and withdrawing on the rollup, and withdrawals proven against a settled checkpoint |
| `agent_plugin.ts` | The agent plugin against the programs on the validator |
| `plugin_unit.ts` | The plugin's parts without a chain: the guard, the allowance rail, the batcher, the private RPC config |
| `unit/` | The SDK's and the plugin's parts that need no validator: byte layouts, proofs, money, saved files. `npm run sdk:test` runs them alone |
| `site/` | The website's page scripts, run in a small fake browser: `npm run site:test`. They live here because everything under `apps/site/` is published |
| `shared/fails-until-fixed.ts` | Marks a test for a bug that isn't fixed yet, for every suite in the repo ([how](../docs/testing.md#a-test-for-a-bug-that-isnt-fixed-yet)). No tests of its own |
| `shared/found.ts` | Gives a value back, and fails the test when there is none. For every suite in the repo. No tests of its own |
| `helpers.ts` | Shared setup. No tests of its own |

`neuron_guard.ts` needs the model program and the model's tools built first (`npm run model:build-programs` and `cargo build --release --manifest-path packages/model/Cargo.toml`): the validator loads `apps/chain/target/deploy/neuron_llm.so` when it starts, so without it no test here runs.

The last group in `agent_plugin.ts` runs the plugin through Neuron Agent's real plugin loader. It looks for Neuron Agent in `~/neuron-agent` (or `NEURON_AGENT_DIR`) and is skipped when it isn't there.

The rollup's tests are in [`apps/chain/sequencer/tests`](../apps/chain/sequencer/tests) and [`apps/chain/node/tests`](../apps/chain/node/tests). The model's are in [`packages/model/`](../packages/model), and the API server's in [`apps/api/`](../apps/api) and [`packages/`](../packages). The [root README](../README.md#tests) lists every suite and how to run it.
