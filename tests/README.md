# tests

Tests for the Solana programs, the SDK, the agent plugin and the site's pages. Every other suite is beside its code, and the [root README](../README.md#tests) lists them all with their commands.

| Run | It covers |
|---|---|
| `anchor test` | Builds the programs, starts a local validator, and runs every file here and in `unit/` |
| `npm run sdk:test` | Only `unit/`, the SDK's and the plugin's parts that need no validator |
| `npm run site:test` | `site/`, the pages' scripts in a small fake browser |

## What may surprise you

- `anchor test` needs the model's program and tools built first, or no test in it runs: the validator loads `apps/chain/target/deploy/neuron_llm.so` when it starts.

  ```bash
  npm run model:build-programs
  cargo build --release --manifest-path packages/model/Cargo.toml
  ```

- One group in `agent_plugin.ts` runs the plugin through Neuron Agent's real plugin loader. It looks in `~/neuron-agent` (or `NEURON_AGENT_DIR`) and is skipped when that isn't there.
- One test of the check's judge waits ten minutes, so it runs only with `NEURON_CHECK_SLOW=1`.
- The site's tests are here because everything under `apps/site/` is published.
- A test for a bug that isn't fixed yet is marked, not changed to match the bug ([how](../docs/testing.md#a-test-for-a-bug-that-isnt-fixed-yet)).
