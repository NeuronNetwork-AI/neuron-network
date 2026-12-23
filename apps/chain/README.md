# Neuron rollup (sequencer v0)

A single-sequencer SVM chain built on Anza's [`solana-svm`](https://docs.rs/solana-svm) (Agave v4.4.2, with the runtime features of v3.0.13, which it ran on before; see below), the same execution engine as Solana mainnet, packaged as a library. Solana programs run **unchanged**. The rollup adds **`sol_infer`** syscalls for deterministic inference. Where it sits among the other parts is in the [root README's architecture](../../README.md#architecture).

**Why `solana-svm` and not a full Agave fork or an existing rollup stack:** no open-source SVM rollup we found both settles to Solana and allows custom syscalls. MagicBlock's validator appears to be source-available with commercial restrictions, and SOON settles to Ethereum. `solana-svm` is Apache-2.0, battle-tested on mainnet, and lets us build the syscall registry ourselves, which is where `sol_infer` lives. Consensus, gossip and turbine aren't needed for a single sequencer.

## What v0 does

| Piece | Where |
|---|---|
| Executes Solana transactions with Agave's `TransactionBatchProcessor`: BPF loaders, System and Compute Budget builtins, full standard syscall set | `sequencer/src/rollup.rs` |
| Runtime features: exactly Agave 3.0.13's set, which the chain ran on before 4.4, so every block already on a chain re-executes the same way. That means 4.4's newer features stay off (account data direct mapping among them), 3.0.13's rent sysvar is kept, and so are the stack frame gaps. Programs in sBPFv3, the format Solana's mainnet and devnet take now, load and run beside the older ones | `sequencer/src/features.rs` |
| What a Solana Bank does around the SVM: admission checks (size and shape limits, sanitization, unique account keys, reserved sysvar/builtin accounts demoted to read-only, signature checks, a 150-block recent-blockhash window, duplicate rejection, compute-budget parsing), a per-block compute budget, fee-only rollback for failed transactions, and keeping the program cache in step with program accounts | `sequencer/src/rollup.rs` |
| Per-block clock (timestamp recorded in the block, so re-execution sees the same time), a **state root** (Merkle over every account; each account's leaf is kept until the account is written again, so a block hashes only what it changed, on several threads when that's megabytes) and a chained blockhash that commits to the block's transactions | `rollup.rs`, `state_root.rs` |
| `sol_infer_matmul_i8`: int8 × int8 → int32 matmul as a native syscall, charged in compute units, exact (no overflow within limits) | `sequencer/src/infer.rs` |
| `sol_infer_attn_i8`: one attention head of the Neuron LLM, run natively by calling the same `neuron-llm-core` function (`attend_head`) the program's bytecode build runs, so both give identical results. Charged `100 + ⌈t_len · (2·hs + 16) / 64⌉` CU | `sequencer/src/infer.rs`, `packages/model/core` |
| `sol_infer_layer_i8`: one whole transformer layer of the Neuron LLM (norms, attention, feed-forward), and `sol_infer_classify_i8`: the final norm, the classifier (in blocks for a big vocabulary) and picking the token. Both run the same `neuron-llm-core` functions as the bytecode build, read the weights where they lie and are charged before any work | `sequencer/src/infer.rs`, `packages/model/core` |
| Language models placed in the genesis state, already finalized: no upload, and the genesis state root commits to every weight (`[[genesis.models]]`) | `sequencer/src/models.rs`, `node/src/genesis.rs` |
| Demo SBF program calling the syscall, plus the same matmul in plain bytecode for comparison | `programs/infer_demo` |
| The runnable node: block loop, append-only block log, replay, Solana-compatible JSON-RPC + PubSub, settlement checkpoints | `node/` (`neuron-node`) |
| The bridge's node side: proof snapshots at checkpoint slots, `getAccountProof`, and the deposit relayer for [`neuron_bridge`](../../programs/neuron_bridge/README.md) | `node/src/chain.rs`, `rpc.rs`, `bridge.rs` |

## Measured: what a multiply-add costs

From `tests/sol_infer.rs`, the same int8 matmul via plain SBF bytecode (Solana today) and via `sol_infer`, on the real SVM:

| Workload | Plain bytecode | `sol_infer` |
|---|---|---|
| 16×32×16 (8,192 multiply-adds) | 187,399 CU, **~23 CU per multiply-add** | 1,988 CU (94× cheaper) |
| 64×256×64 (1,048,576 multiply-adds) | exceeds the 1.4M CU transaction limit | 18,255 CU |

(Both include transaction overhead: account creation and parsing.)

**What this means for [docs/planning/03-llm-on-solana.md](../../docs/planning/03-llm-on-solana.md):** a naive int8 loop on mainnet costs about 23 CU per multiply-add, so one 1.4M CU transaction does roughly 60k multiply-adds. An 8M-parameter model needs about 8M multiply-adds per token, so **~140 transactions per token** at this rate. That's above the doc's 4–100 estimate. Hand-optimized kernels (unrolling, packing four int8 values per register) should cut it by a few times, but Tier 1 will be measured in tens of transactions per token, not single digits. On the rollup, the same token is **one transaction** (~130k CU).

`MACS_PER_CU = 64` is a placeholder for the syscall's price. Calibrate it against real CPU throughput before anything depends on it.

## Build and test

The rollup needs Rust 1.98.1 (Agave 4.4); `apps/chain/rust-toolchain.toml` selects it when cargo
runs inside `apps/chain/`, which the npm scripts do. The rest of the repo stays on the root
toolchain.

```bash
anchor build                                    # neuron_allowance.so / neuron_settlement.so
npm run chain:build-programs                    # infer_demo.so -> apps/chain/target/deploy
npm run model:fetch                             # the small models the LLM tests run
npm run model:build-programs                    # neuron_llm.so / neuron_llm_rollup.so -> apps/chain/target/deploy
npm run chain:test                              # sequencer + node tests
(cd apps/chain && cargo test -p neuron-sequencer --test sol_infer -- --nocapture)    # prints the CU comparison
npm run chain:test-security                     # just the security regression tests
npm run chain:smoke                             # real web3.js / spl-token / Anchor against neuron-node
npm run chain:settlement-e2e                    # checkpoints on solana-test-validator (port 18899)
npm run chain:bridge-e2e                        # deposit → relay → withdraw → settle → finalize, plus a restart
```

## The node (`neuron-node`)

```bash
npm run chain:node                              # node/dev.toml: RPC http://127.0.0.1:8999, ws :9000
neuron-node --config node/dev.toml [--data-dir D] [--rpc-addr A] [--block-time-ms N] [--no-settlement]
neuron-node replay --data-dir D                 # re-execute from genesis, exit 1 on the first mismatch
neuron-node follow --from URL --data-dir D      # follow another node: run its blocks again, make none (below)
neuron-node check-answer --from URL <conversation> [<slot>]   # check one answer, without a copy of the chain (below)
neuron-node write --for URL --data-dir D        # write answers for another node on this machine's cards (below)
neuron-node info --config C                     # genesis blockhash + state root (hex, base58)
neuron-node init-settlement --config C --admin <upgrade-authority keypair>
```

Point any Solana client at `http://127.0.0.1:8999` (`solana -u http://127.0.0.1:8999 …`, `new Connection(url)`, `AnchorProvider`).

- **Config** (TOML, or JSON): `data_dir`, `rpc_addr` (default `127.0.0.1:8999`), `block_time_ms` (400), `empty_block_ms` (2000), `rpc_auth_token`, `rpc_cors_origins`, `airdrop_max_lamports` (10 SOL; 0 disables), `tx_history_slots`, `[genesis]` (`genesis_time`, `accounts` by `pubkey` or `keypair` + `lamports`, `programs` by `program_id` + `path`, `faucet_keypair`, `models` by `path` + `address` + `program_id` + `authority`: language models placed in slot 0 already finalized, so nothing is uploaded and the genesis state root commits to every weight; see `sequencer/src/models.rs`), optional `[settlement]` (`solana_rpc_url`, `chain_id`, `sequencer_keypair`, `every_blocks`, `headers`), optional `[storage]` (`snapshot_every_slots` (1,000), `snapshots_keep` (3), `archive_max_bytes` (0: keep every block)). Relative paths are relative to the config file. `${NAME}` is expanded from the environment in `rpc_auth_token`, `solana_rpc_url`, `headers` values and every keypair path. See `node/dev.toml`.
- **Blocks:** transactions go to a mempool (at most 50,000 transactions and 64 MiB) after the same admission checks a block applies. A block is produced as soon as transactions are pending, at most one every `block_time_ms` from the start of the last (a block that ran longer is followed 10 ms after it ends, time for reads and new transactions), and an empty one after `empty_block_ms` of nothing, at wall-clock time. Each block's log line says how long it ran and how long its state root took. It takes transactions in arrival order while they fit (2,000 transactions, 48M requested compute units); the rest wait for the next block. A panic while producing a block exits the process (status 70); nothing of that block was persisted, so a restart replays to the last good block.
- **Persistence:** `data_dir/genesis.json` (resolved genesis, program ELFs copied to `data_dir/programs/` and model blobs to `data_dir/models/`, each pinned by sha256, genesis blockhash and state root) and `data_dir/blocks.jsonl`, one fsynced line per block: slot, timestamp, the transactions that landed as base64 bincode, their outcomes, blockhash, state root. Transactions rejected before execution changed nothing and are not recorded (their status is reported for 150 slots); replay re-checks every recorded transaction. Genesis files, program copies and directories are fsynced, and a new genesis is never created in a data dir that already has a `blocks.jsonl`. A restart replays the log (streamed) and refuses to start on any mismatch. An interrupted last line is dropped. Nothing changes state outside a block: `requestAirdrop` is a system transfer signed by the genesis-funded faucet.
- **Snapshots and archives (`[storage]`):** every `snapshot_every_slots` slots, and when the node stops (Ctrl-C or SIGTERM), it writes `data_dir/snapshots/snapshot-<slot>.bin`: the accounts that differ from genesis (a model placed at genesis never changes, so it's left out), the genesis accounts deleted since, the tip's header, the recent blockhashes and the signatures seen with them, ending in a SHA-256 of the file (`node/src/snapshot.rs`). A restart restores the newest snapshot that reads and restores (genesis rebuilt from the data dir, the snapshot's accounts on top, the state root recomputed and compared), re-executes the blocks recorded after it, and re-indexes the `tx_history_slots` blocks before it from their records (headers, transactions, the address index), so lookups work as before the restart. At each snapshot `blocks.jsonl` rolls over into `data_dir/blocks/blocks-<first>-<last>.jsonl`, gzipped in the background. Past `archive_max_bytes` the oldest archives are deleted, never one the oldest kept snapshot doesn't cover; `neuron-node replay` then starts from the oldest snapshot. Block records also carry return data and inner instructions, so re-indexed transactions read exactly as they did. Headers in memory are pruned with `tx_history_slots`.
- **Chain identity (genesis version 2):** the genesis hash commits to the genesis time and state root, and each blockhash to `(parent, slot, timestamp, state root, transactions root)`, where the transactions root is a Merkle root over the landed transactions' signatures and outcomes (status, fee, compute units). Data dirs (and settlement `RollupState`s) from before this are a different chain: the node refuses a version-1 `genesis.json` with an explanation; start a new data dir.
- **RPC:** HTTP JSON-RPC on `rpc_addr`, PubSub on port + 1. There is one sequencer, so every commitment is the same view, included transactions report `finalized`, block height = slot, and `lastValidBlockHeight` = slot + 150.
  - **Private by default:** bound to 127.0.0.1, no CORS headers, and browser WebSocket connections (any `Origin` header) refused, unless `rpc_cors_origins` lists the origin (`node/dev.toml` allows the local explorer page, `http://localhost:4173` and `http://127.0.0.1:4173`). With `rpc_auth_token`, every JSON-RPC and PubSub request needs `Authorization: Bearer <token>` or `?token=<token>` (401 otherwise). web3.js: `new Connection("http://host:8999/?token=…")` covers both HTTP and the WebSocket (web3.js keeps the query string), or pass `httpHeaders` plus a `wsEndpoint` with `?token=`. `GET /health` stays open.
  - **Health:** `GET /health` and getHealth report block production: `ok`, or once no block was produced for 3 × `empty_block_ms`, HTTP 503 `behind` and JSON-RPC `-32005`.
  - **Chain info:** getHealth, getVersion, getGenesisHash, getSlot, getBlockHeight, getEpochInfo, getLatestBlockhash, isBlockhashValid, getMinimumBalanceForRentExemption, getFeeForMessage, getRecentPrioritizationFees, getTransactionCount, getBlockTime, getFirstAvailableBlock, minimumLedgerSlot (both: the oldest slot whose transactions are held, 0 unless `tx_history_slots` prunes), getIdentity.
  - **Blocks (for explorers):** every slot from genesis to the tip is a block, empty heartbeat blocks included.
    - getBlock: `encoding` json, jsonParsed, base64 or base58; `transactionDetails` full, accounts, signatures or none; `rewards`.
      - It returns `{blockhash, previousBlockhash, parentSlot, blockHeight (= slot), blockTime, transactions | signatures, rewards: [], neuron: {stateRoot, txRoot}}`. Each transaction is getTransaction's JSON without `slot` and `blockTime`.
      - `neuron` (hex) is non-standard: with it, `blockhash = sha256("neuron-block-v2" ‖ previousBlockhash ‖ slot LE ‖ blockTime LE ‖ stateRoot ‖ txRoot)` can be checked. txRoot is all zeros for an empty block.
      - Slot 0 is genesis (`previousBlockhash` 1111…1111).
      - Errors: a slot past the tip gets `-32004` "Block not available for slot N"; a pruned slot gets `-32001` "Block N cleaned up …".
      - A `full` block larger than `max_response_bytes` gets `-32012`; use `signatures` plus getTransaction.
      - So does a `full` block with more instruction data than one response gives in base58 (see Limits); `base64` returns it.
    - getBlocks(start, end?) and getBlocksWithLimit(start, limit): capped at 500,000 slots, checked as Agave does (`end` is clamped to the tip first). Errors are `-32602` "Slot range too large; max 500000" and "Limit too large; max 500000".
    - getSignaturesForAddress(address, {limit (default and max 1000), before, until}):
      - Newest first, ordered by slot and then by position in the block.
      - Each entry is `{signature, slot, err, memo: null, blockTime, confirmationStatus: "finalized"}`.
      - `before` and `until` are exclusive positions: they may be any landed transaction. An unknown `before` returns `[]`; an unknown `until` means no lower bound.
      - It's backed by an address index over every account key of each landed transaction. The index is built at block commit and rebuilt by replay, so it survives restarts, and it is pruned with `tx_history_slots`.
  - **Accounts:** getBalance, getAccountInfo, getMultipleAccounts (base64, or base58 for up to 128 bytes of data; jsonParsed and base64+zstd are answered in base64; dataSlice), getProgramAccounts (dataSize/memcmp, withContext), getTokenAccountBalance, getTokenSupply, getTokenAccountsByOwner.
  - **Transactions:** sendTransaction (base58/base64, preflight unless skipPreflight, `-32002` with `{err, logs, unitsConsumed, …}`), simulateTransaction (sigVerify, replaceRecentBlockhash, accounts in base64, innerInstructions), getSignatureStatuses, getTransaction (json, jsonParsed, base64, with `meta.innerInstructions`, so `emit_cpi!` events decode), requestAirdrop.
  - **WebSocket:** signatureSubscribe (notifies immediately if already processed), slotSubscribe, logsSubscribe, and their unsubscribes.
  - Legacy transactions only (v0 is rejected with a clear error).
  - **Limits:** see "Admission checks and limits" below. Batches of up to 100 requests; at most `max_concurrent_heavy` simulations and account scans at once (busy: `-32603`); getProgramAccounts, getTokenAccountsByOwner, getMultipleAccounts and simulateTransaction return at most 16 MiB of account data (`-32012`, narrow with filters or `dataSlice`); WebSocket: 1,024 connections, 100 subscriptions per connection, 64 KiB messages. A panic in a handler is answered as JSON-RPC `-32603`.
  - **Base58:** it takes time with the square of the length, so it is kept small, with Agave's limits where Agave has one.
    - Account data: 128 bytes at most (`-32600` "Encoded binary (base 58) data should be less than 128 bytes, please use Base64 encoding."), and not at all for a simulation's accounts.
    - A memcmp filter compares at most 128 bytes, in base58 or base64 (`-32602`).
    - A simulation returns at most as many accounts as its transaction names (`-32602` "Too many accounts provided; max N").
    - Instruction data is base58 in `json` and `jsonParsed`, as on Solana, and an instruction here can be 64 KiB. One response gives at most what eight of those cost to encode (the squares of the lengths, added up), a second or two of one core; past that, getBlock, getTransaction and a simulation's `innerInstructions` get `-32012`. One transaction's own instructions never reach it.
  - **The chain lock:** making a block takes it to write. A request holds it only to pick up what it answers with, and encodes after releasing it, so a slow or large response never holds up a block.
- **Bridge:** `[bridge]` (`relayer_keypair`, `poll_ms`, default 2000; needs `[settlement]` for the Solana RPC and chain id) runs the deposit relayer. It reads the Solana bridge's deposits at finalized commitment and submits `rollup_relay_deposit` for each one, in order, straight into the mempool. The relayer must be funded at genesis (it pays for wrapped mints and recipients' token accounts) and be the key `rollup_initialize` set. `--no-bridge` turns it off. `[[genesis.programs]]` takes an optional `upgrade_authority` (base58), recorded in the programdata like a Solana deploy: the rollup still refuses upgrades, so it only gates one-time setup such as `rollup_initialize`.
- **Account proofs (non-standard RPC):** with `[settlement]`, the node keeps the state root's leaves every `every_blocks` slots, the last `proof_snapshots` (default 32) of them; replay rebuilds them. That costs 64 bytes per account per snapshot. The poster checkpoints exactly those slots.
  - `getProofSnapshots` returns `[{slot, stateRoot}]`, oldest first.
  - `getAccountProof(pubkey, {slot?})` returns `{slot, stateRoot, leaf, leafIndex, leafCount, proof: [hex], account}` against that snapshot (the newest if `slot` is omitted).
  - The account is today's, and is only returned if it hasn't changed since that slot; otherwise prove it against a later snapshot. This is what `finalize_withdrawal` checks on Solana.
- **Settlement:** with a `[settlement]` section, a background task posts `post_checkpoint(slot, blockhash, state_root, prev)` to `neuron_settlement` (`GkewMsEjtawJfjikMb3EajZFgfSQdZpLXBxxVKTv3yqu`, state PDA `["rollup", chain_id LE]`) every `every_blocks` blocks, always at a slot that is a multiple of `every_blocks` (where the proof snapshots are). It is off the block path: retries (resyncs included) back off from 1s up to 60s, it resyncs from `RollupState` on restart and on WrongParent/SlotNotIncreasing, it caps each checkpoint at a 1,000,000-slot gap, and it refuses to extend an on-chain checkpoint that isn't one of its own blocks. The node refuses to start if `sequencer_keypair` can't be read. `solana_rpc_url` is typically a private provider URL with an API key (`https://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}`; `headers` for header-auth providers): every settlement log line and error is redacted (userinfo, query values, long path tokens and header values become `***`). Use separate keys for the faucet, the genesis funds and the sequencer.

## Following a chain

```bash
npm run chain:follow -- --from http://127.0.0.1:8999       # a release build; the copy goes in ./operator-data
neuron-node follow --from URL --data-dir D [--rpc-addr A] [--no-solana] [--no-report]
```

A following node makes no blocks. Whoever runs one is an operator. It takes another node's blocks, runs every one again, and stops at the first whose result differs from what that node recorded. `--from` is the other node's RPC address, or a site that passes `/sync` on to it (the story's driver does, see [apps/api/deploy](../api/deploy/README.md#operators)).

- **Starting.** A new data dir downloads the chain's genesis file, the programs and models it names, and the newest snapshot the other node has (`--max-download-mb`, default 8192).
  - Each program and model must have the sha256 the genesis file gives, and the genesis rebuilt from them must hash to the genesis blockhash.
  - A snapshot's accounts must hash to its own state root. That says the file is whole. It doesn't say the file is the chain's state: the first checkpoint on Solana that matches after it settles that, because a block run from a wrong state gets another state root and so another blockhash.
  - A node with no snapshot is followed from its first block.
  - A first start that is cut short, or runs into the download limit, can be run again in the same data dir. It keeps the files it has and gets the rest.
- **Following.** Blocks are run in order (`Node::apply`) and compared field by field: state root, blockhash, parent, timestamp, and each transaction's error, fee and whether it ran. What the node writes to its block log is its own record of each block, so its data dir is a chain's data dir like any other. `neuron-node replay` checks it, and a restart carries on from the newest snapshot it saved. Snapshots are saved every 1,000 blocks and on the way out, and the newest three are kept. Archived blocks are kept up to `--keep-blocks-mb` (default 1024).
- **What it reads.** The node holds an answer from the followed node in memory only up to a limit, counted after any gzip is undone: 1 MiB for `/sync`, 16 MiB for the genesis file and 64 MiB for a batch of blocks (a batch is about 8 MiB). A bigger answer is refused, so the node it follows, or anything on the way, can't make it run out of memory. Downloads to disk count against `--max-download-mb`.
- **A block that differs** stops the node with the slot and every field that differs, and the process exits with an error. From that moment its own `/sync` gives out nothing more, because what it has in memory isn't the chain. It can't stop the block or tell anyone but its own log and its report.
- **Solana.** When the followed node says it posts checkpoints, the node reads the newest one from Solana itself (`--solana-rpc`, default `https://api.devnet.solana.com`; `--chain-id` to give the chain id yourself rather than take the followed node's word for it) and compares it with its own block at that slot, once a minute while it is caught up. A checkpoint that differs stops the node like a block that differs, and so does a chain id registered for another chain (another genesis): the node was given the wrong chain or the wrong chain id. A checkpoint for a block before the node's snapshot is out of its reach and is skipped. `--no-solana` turns the comparison off.
- **Reports.** The node makes a key of its own on the first start (`operator-key.json` in the data dir, or `--key`). Every ten minutes (`--report-every-secs`, 60 at least) it signs the block it has reached and posts `{message, signature}` to `--report-to` (default `/feed/operators` at the address followed). The story's driver takes one report a key every four minutes at most, except one that names a block that differs. It lists a new key once three of its reports have matched the driver's blocks over at least 15 minutes, and marks a result that differs as not confirmed ([apps/api/deploy/README.md](../api/deploy/README.md)). The message is the line `Neuron Network: an operator's report` and then JSON: the chain's genesis blockhash, the key, the slot with its blockhash and state root, when and where this copy started, how many blocks it has run, the newest checkpoint on Solana that matched, the block that differed if one did, and the time. On a chain with the model lane the report is version 3 and also has `answers`: `{"mode": "picked", "from": S, "seen": N, "run": R}`, the answers in the blocks after slot S that the node saw and how many it ran again. Under `picked`, `run` counts a conversation for at most a two-hundredth of `seen` (at least 1) each time it is checked, so it can be lower than what was run but never higher. `mode` is `all` (every answer, so `run` equals `seen`), `picked` (a share, chosen by `--check-answers`) or `none` (`seen` and `run` 0, taken as recorded, with no `from`). A data dir keeps the counts between starts, and a restart counts nothing twice: answers it runs again from blocks it had already been through, as it replays or after, aren't counted again. A start with another setting counts anew from where it was (`answers_from`, `answers_mode`, `answers_seen` and `answers_run` in `operator.json`). A node whose machine lacks the memory for a model takes that model's answers as recorded (see "Checking" under answers in blocks), and its report is then version 4. Those answers are counted apart, as `"taken": T`, and are not in `seen`, so `seen` and `run` are the answers of the models it runs, and under `all` `run` still equals `seen`. `"recorded": ["<model address>", ...]` names the models it takes as recorded since it started, and is left out after a start where they fit again, while `taken` keeps the count since `from` (`answers_taken` in `operator.json`). A node that has taken none this way sends version 3 as before. A collector that takes only version 1 or 2 turns a version 3 report down rather than read it as more than it says, and one that takes only up to version 3 turns a version 4 one down; version 2 reports (`{"checked": true, "from": S}` or `{"checked": false}`) are still read. The signature is ed25519 over the message, in base64. If nothing at that address collects reports, the node says so once and stops sending. `--no-report` sends none.
  - A report is the operator's word. It shows which key signed it. It doesn't show the work was done: the values in it are public, so an operator could copy them.
- **Its own RPC.** With `--rpc-addr` the node serves its copy over JSON-RPC, read-only: sendTransaction and requestAirdrop are refused. Another node can follow it from that address.
- **Away too long.** A following node that comes back after the followed node pruned the blocks it needs is told so and stops. Start again in a new data dir.
- **A rule change.** A chain's rules are in its genesis file (`upgrades`), and a chain can switch one on from a set slot (post-quantum keys, the model lane, answer levels). A following node asks for the followed node's genesis file when it starts and once a minute, and says in its log when there is a change it doesn't have. It checks every block before that slot and stops there, without calling the next one wrong. With `--accept-upgrades` it takes the change on and carries on with the same copy, also when one is scheduled while it runs. It takes on nothing but rules that start after its own tip: a copy that went past the slot without the rule has to start again in a new data dir. A genesis file that doesn't hold together is refused and the copy keeps its own. Taking a change on opens the copy again, and connections to its RPC are closed then.
- **New models.** When the chain announces a model, the node downloads its file from the followed node and checks it against the hash the chain has for it, ahead of the block that adds it. A new copy gets the files of models added before its snapshot too. `--max-download-mb` is also the largest such file it takes. A model this build can't run stops the node before the block that adds it, with a message to update.
- **Memory for the models.** To run answers again, the node reads each model's whole file into memory and keeps it until it stops. That is 4.0 GB for Qwen3-4B, and about 8.1 GB when it runs on the processor. A model that doesn't fit in the memory free at that moment has its answers taken as recorded until the node starts again, and the log says so with both numbers. `--trust-answers` runs none, and loads no model.
- `--history-slots` (default 2000) is how many blocks' transactions the node holds in memory. A followed node with `rpc_auth_token` is given the token from the `NEURON_FOLLOW_TOKEN` environment variable.

**What a node gives a following node.** `GET` routes on the RPC address, behind the RPC token when one is set. They serve what the chain is made of and nothing else in the data dir. One of them also takes something in.

| Route | Gives |
|---|---|
| `/sync` | The chain (genesis blockhash and state root), the tip, the snapshots it has with their sizes, whether it posts checkpoints (`chainId`, `everyBlocks`) and whether it is itself following another node |
| `/sync/genesis.json` | The genesis file |
| `/sync/file/<path>` | A program or model the genesis file names, by the path it gives, or a model announced or added since (`models/<address>.nllm`). Any other path is 404 |
| `/sync/snapshot/<slot>` | A snapshot |
| `/sync/upload/<address>` | How much of an announced model's file this node has. `POST` takes the next piece of it from the key that adds models (see "Adding a model"). A following node refuses both |
| `/sync/blocks?after=<slot>[&limit=<n>][&wait=<ms>]` | The block records after `slot`, in order, one JSON object a line, as in the block log. At most `limit` (200 by default, 1,000 at most) and about 8 MiB. `X-Neuron-Tip` is the tip's slot. With `wait`, a request already at the tip is held until the next block or that long (20 s at most). Gzipped when the client accepts it. Blocks the node has pruned get 410 with the oldest slot it can still give |

Measured on one laptop (Apple M4 Pro) on Agave 4.4.2, following a local chain that writes the story with SmolLM2-360M-Instruct at about 4.5 blocks a second: one node started from the first block and kept up. Stopped and started again 767 blocks behind, it caught up at about 7 blocks a second. A second one, started beside it, downloaded the 366 MB model and the 46 MB snapshot at slot 1,000 and caught up too. Both stopped at slot 3,009 on the chain's blockhash and state root, and `replay` passed on both data dirs.

## Admission checks and limits

Every transaction passes these before it is queued (whatever `skipPreflight` says) and again when a block includes it (so replay enforces them). A rejected transaction changes nothing, pays nothing and is not recorded.

| Check | Limit | Error (block / RPC) |
|---|---|---|
| Wire size | 64 KiB decoded; base64 ≤ 87,384 chars; base58 ≤ 1,683 chars (a Solana-sized transaction; base58 decoding is quadratic) | `SanitizeFailure` / `-32602` |
| Signatures | exactly `num_required_signatures` | `SanitizeFailure` / `-32013` |
| Static account keys | 38 (what fits in a 1,232-byte packet; Agave's compute-budget parser panics past it, and CPI indexes accounts as u8) | `TooManyAccountLocks` / `-32002` |
| Message | sanitized; account keys unique (`AccountLoadedTwice`), at most 64 locks; reserved sysvar and builtin accounts are demoted to read-only | `-32602` or `-32002` |
| Loader-v3 | top-level BPFLoaderUpgradeable instructions (deploy, upgrade, write, close, set-authority, extend, ...) are refused: programs are deployed at genesis | `InvalidProgramForExecution` / `-32002` |
| Compute budget | valid instructions; a block holds at most 48M requested CU | `WouldExceedMaxBlockCostLimit` (the node defers instead) |
| Signatures, blockhash, duplicates | valid; one of the last 150 blockhashes; not already landed | `SignatureFailure` `-32003`, `BlockhashNotFound`, `AlreadyProcessed` |

A resubmitted transaction that already landed returns its signature without being queued again. Duplicate detection keeps a signature only while its blockhash is in the 150-block window.

The program cache is checked against each program's deployment slot (`check_program_modification_slot`) and programs changed by a block are merged into it, so a redeploy (admin `deploy_program`, or a loader-v3 CPI) runs the new code from the next block, a closed program stops running, and the SVM's random cache eviction can't change results.

`sol_infer_matmul_i8` takes `flags = 0` only and an output of at most 10 MiB, maps the output before doing any work, and computes straight into it.

`sol_infer_classify_i8` takes the address of a 72-byte struct (x, rms, classifier, scales, rng and output addresses; then `dim, vocab, temp_q16, min_p_q16, flags`, and the number of classifier blocks). Flag bit 0 adds a repetition penalty: 16 more bytes, the address and count (at most 256) of recent token ids and the penalty in Q16.

`sol_infer_attn_i8` takes one argument, the address of a 72-byte struct (six u64 VM addresses: query, transposed keys, key scales, values, value scales, output; then `aq: i64`, and `hs, ms, t_len, flags: u32`). It requires `1 ≤ hs ≤ 64`, `1 ≤ t_len ≤ ms ≤ 4096` and `flags = 0`, charges before any work, maps the `hs`-value output first, and copies only the `t_len` attended positions of each key row. The LLM end-to-end tests (`sequencer/tests/llm.rs`) compare the whole session with a host run after every layer.

Timestamps: a block's timestamp is the sequencer's wall clock (never going backwards, with no upper bound), so run NTP on the sequencer.

Known limits, not yet addressed: account scans are O(all accounts) per call (no owner index), and the state root, though it only rehashes the accounts a block wrote, rebuilds its Merkle tree over every account's leaf each block; block headers stay in memory for every slot (144 bytes each); landed transactions, and the getSignaturesForAddress index over them (16 bytes per account key per transaction), do too unless `tx_history_slots` is set.

- `fixtures/spl_token.so`, `fixtures/spl_associated_token_account.so`: dumped from mainnet (`solana program dump`). sha256 `8190d3f7…a697` and `6804554e…374d`.
- `programs/infer_demo` is its own workspace, resolved for the Rust 1.84 SBF toolchain. Mainnet would reject it at deploy time, because `sol_infer_matmul_i8` only exists here.

## Big models

A chain can be created with room for models of a billion parameters or more. It is off by default, and a chain that already exists can't take it on, because it changes what the genesis state may hold:

```toml
[upgrades]
big_models = true
```

It takes a rule of its own because one layer of SmolLM2-1.7B is 67.3 MB, and the layer call reads a layer's weights in one piece. Solana's runtime (`solana-program-runtime` 4.4.2 here) never hands a program an account over 10 MiB, and a transaction on Solana may ask for 1.4M compute units and load 64 MiB of accounts. With `big_models`:

| | A chain without it | With `big_models` |
|---|---|---|
| A model's unit (a layer, a classifier block) placed at genesis | at most 10 MiB | a unit over 10 MiB gets an account of its own, at most 128 MiB. The rest of the model is cut as before |
| Compute units one transaction may ask for | 1,400,000 | 3,000,000 |
| Account data one transaction may load | 64 MiB | 256 MiB |
| `sol_infer_layer_i8` | weights in the program's memory | flag bit 0 (`LAYER_WEIGHTS_BY_ACCOUNT`): the weights are read where they lie, in one of the transaction's accounts, and never copied into the VM |
| `sol_infer_classify_i8` | at most 2^26 multiply-adds | at most 2^28, as for a layer |
| `sol_infer_account_read(key, offset, dst, len)` | not there | copies at most 1,024 bytes of one of the transaction's accounts: enough for a program to check a part's header |

The block's budget stays 48M requested compute units, and a transaction still names at most 38 accounts. An account over 10 MiB can only be read: a transaction that names one as writable is refused before it runs (`InvalidWritableAccount`). The engine checks the rent of every writable account before a transaction runs, and since Agave 4.x that check panics over 10 MiB.

The program's side is instruction `11`, StepInPlace (`programs/neuron_llm`, the rollup build). The layers it will read are in the transaction without being among the instruction's accounts: a client names them on the Compute Budget instruction, which ignores its accounts. The program reads each one's header with `sol_infer_account_read`, checks it against the model's own table of parts, and passes its address to the layer call. A part that isn't the model's is refused (`sequencer/tests/llm.rs`, `llm_in_place_parts_are_checked`).

Measured with SmolLM2-1.7B-Instruct on a local chain (an M4 Pro laptop, `node packages/model/scripts/story-check.cjs --model smollm2-1.7b-instruct`):

| | |
|---|---|
| The model at genesis | 1.72 GB in 38 accounts. 24 of them are one layer each, 67.3 MB, read in place |
| Starting the node with it | 22 to 26 seconds |
| Transactions per position | 13: twelve with two layers each, one for the classifier |
| A transaction with two layers | 2.22M compute units at the start of a text, 2.49M at position 1,828 of the 2,048 the model can hold |
| The classifier's transaction | 1.63M compute units |
| Speed | about 5.5 positions a second, 16 transactions to a block |
| A long text | a prompt of 1,816 tokens and 12 new ones: 21,936 transactions in 351 seconds, none failed, and the reply the same as the host's token for token |

Two chains created from the same accounts have the same genesis hash whether or not `big_models` is set. The setting is recorded in `genesis.json`, not in the hash. A genesis that holds a big model can only be made with it.

## Wide models

Qwen3 needs one more rule. Its heads aren't the model's width divided by its heads (Qwen3-0.6B has 16 heads of 128 on a width of 1,024), it normalizes each head's query and key before RoPE, its norms use an epsilon of 1e-6 instead of 1e-5, and its vocabulary is 151,936 tokens: more than two bytes hold, and a classifier of 2,048 × 151,936 multiply-adds, more than one transaction may do. A chain created with `big_models` can take this as well, and again only a new chain:

```toml
[upgrades]
big_models = true
wide_models = true
```

| | A chain with `big_models` | With `wide_models` too |
|---|---|---|
| `sol_infer_layer_i8` | heads of dim / n_heads, epsilon 1e-5 | flag bit 1 (`LAYER_WIDE`): 16 more bytes (120 in all) give the head size, the features (`QK_NORM`) and the epsilon. A wide layer is charged for its queries' and keys' extra work (their norms and RoPE) on top |
| `sol_infer_logits_i8` | not there | a piece of a position's classifier: its blocks' scores are written into the session, and the last piece (flag bit 0) picks the token from all of them, with the repetition penalty if flag bit 1 is set (recent tokens as u32). Charged like `sol_infer_classify_i8` for its columns, and for a pass over the whole vocabulary when it picks |
| Tokens in the program's instructions and session | u16 | u32 for a vocabulary past 65,535 (the model's header says which) |

A genesis that holds a model of this shape can only be made with both (`neuron-node` says so and stops). The program asks for `LAYER_WIDE` only for a layer of this shape and calls `sol_infer_logits_i8` only for such a model, so every other model runs exactly as before, on every chain.

Measured with Qwen3-1.7B on a local chain (an M4 Pro laptop):

| | |
|---|---|
| The model at genesis | 1.73 GB in 60 accounts. 28 of them are one layer each, 50.5 MB, read in place. The rest hold 10 MB or less |
| Starting the node with it | 22 seconds |
| Transactions per position | 12 at the start of a text: nine with three layers each, one with the last layer and a piece of the classifier, and two with its other pieces. 17 from position 484, where three layers no longer fit: fourteen with two layers each and three for the classifier |
| A transaction with three layers | 2.54M compute units at the start of a text |
| A transaction with two layers | 1.95M compute units near position 1,840 of the 2,048 the model can hold |
| A piece of the classifier | 1.68M compute units, 1.72M for the last one, which picks the token |
| Speed | about 6.1 positions a second at the start of a text and 4 near the end of its context, 12 transactions to a typical block and 16 at most |
| A long text | a prompt of 1,831 tokens and 12 new ones: 23,686 transactions in 309 seconds, none failed, and the reply the same as the host's token for token |

Measured with Qwen3-4B-Instruct-2507 on a local chain (the same laptop):

| | |
|---|---|
| The model at genesis | 4.04 GB in 76 accounts. 36 of them are one layer each, 101.2 MB, read in place. The rest hold 10.5 MB or less |
| Starting the node with it | 53 seconds |
| Transactions per position | 40 when it writes: one for each of its 36 layers, since a layer this size leaves too little for a second, and four for the classifier. 36 when it reads a prompt |
| A transaction with one layer | 1.66M compute units at the start of a text, 1.92M near position 1,830 |
| A piece of the classifier | 1.68M compute units, 1.29M for the last one, which picks the token |
| Speed | about 2.7 positions a second at the start of a text and 1.7 near the end of its context, 16 transactions to a full block |
| A long text | a prompt of 1,827 tokens and 12 new ones: 66,216 transactions in 760 seconds, none failed, and the reply the same as the host's token for token |

## The model lane

On a chain with the model lane, asking a model is one transaction and the whole answer arrives in a later block. The node's engine ([`packages/model/engine`](../../packages/model/engine/README.md)) writes the answer away from the block loop, and blocks keep coming while it does. The design is in [docs/model-lane.md](../../docs/model-lane.md). A new chain has it from genesis, and a chain that is already running can take it on (below):

```toml
[upgrades]
big_models = true    # for Qwen3, with wide_models
wide_models = true
model_lane = true

[genesis.lane]       # the chain's rules (these are the defaults)
expiry_slots = 3000  # a request still waiting after this many slots is refunded in full
max_positions = 4096 # words read plus words written that one block's answers may hold
# authority = "…"    # the address of the key that may add models later (unset: none can ever be added)

[[genesis.models]]
# path, address, program_id and authority as for any model at genesis, then:
read_price = 100     # lamports per word a request reads (placeholders until fees are decided)
write_price = 1000   # lamports per word its answer writes

[lane]               # how this node runs the engine: not part of the chain's rules
gpu = false          # a neuron-node built with --features gpu
# cards = "all"      # several cards (below); unset, gpu = true uses the first one
cache_mb = 2048      # conversations' working memory kept between turns
proof_slots = 216000 # how many blocks back an answer can still be proven ("Checking one answer" below)
trust_answers = false
second_look_idle = "all"  # answers this node's cards write that are read again on another card: all, none or a share such as "1/10", while a card is idle
second_look_busy = "1/10" # the same, while every card is busy
check_wait_ms = 10000    # a level 1 answer waits this long for another operator's machine to read it again, then this node's own card does (see "Levels")
check_answers = "auto"  # auto, all, a share such as "1/20", or none (trust_answers = true is none)
```

**The lane program** is built into the node at `NeuronLane111111111111111111111111111111111`, as the System program is. It keeps conversations, each at an address made from its owner and an id, and does nothing else: Open, Add (words), Ask (holds the fee), Cancel, Rewind, Withdraw and Close. A wallet calls it directly and a program calls it by CPI. The accounts' bytes and the instructions are listed in [`sequencer/src/lane.rs`](sequencer/src/lane.rs).

**Answers in blocks.** A block lists the models it adds, the requests it expires and the answers it records, after its transactions. Each must apply to a conversation waiting on that request, or the block is invalid. An answer charges read price × the words since the last answer plus write price × the words written, and what the Ask held beyond that stays in the conversation's balance for the next Ask (Withdraw or Close returns it). Charges are burned, as transaction fees are. The block hash commits to them: `sha256("neuron-block-v3" ‖ parent ‖ slot ‖ time ‖ stateRoot ‖ txRoot ‖ laneRoot)`.

**Checking.** `neuron-node replay`, a restart and a following node run every recorded answer again from its conversation and compare the words, how it ended, the sampling state and the work fingerprint (each pick's position, word and hidden state, hashed in turn; see [the design](../../docs/model-lane.md#work-fingerprint)). The first difference stops them, and its line says what differed: the first different word, or the same words with another fingerprint. `--check-answers` says which are run: `auto` (the default: every answer while the node keeps up, and as many as it can when it falls behind), `all`, a share such as `1/20`, or `none`. A conversation is picked when `sha256(secret ‖ conversation)` falls under a threshold; the node makes the secret when it starts and never shares it, so nobody can tell which answers it will run. Every transaction and state root is still checked, and a picked answer that is wrong stops the node and names the first word that differs. A picked answer is held, with the question as it waited, until its conversation has been quiet for ten minutes (by the blocks' own time), or has waited an hour, whether or not it was closed; then every held answer of the conversation is read in one pass, and the answers that follow each other in one text share it. A rewound conversation is a pass for each branch. Each held conversation waits a random extra time of up to ten minutes, drawn from the secret, and a `picked` report gives `run` rounded down to a twentieth of `seen` (at least 10), with each conversation's pass counted for at most a tenth of that, so that neither shows which conversations were run (see [docs/checking-answers.md](../../docs/checking-answers.md)). At most 128 MB of words are held: past that, the oldest conversation is run early. What is held is saved with each snapshot the node writes, the one it writes when it stops too (`snapshots/held-<slot>.bin` beside `snapshot-<slot>.bin`), so a stop runs none of it and has only the snapshot to write. A restart, after a stop or a crash, takes back what was held at the snapshot it starts from and picks again, with its new secret, from the blocks it replays after it. What it holds again this way is checked when due and isn't counted in a report again. The file names the conversations this node picked: it stays in the data dir and nothing sends it anywhere. When every answer is checked nothing is held. A wrong answer stops the node at the block where it was found and names the answer and the first word that differs. Before it first loads a model to run its answers again, a following node checks that the model fits, with the same check a machine that writes answers makes: the machine's free memory, and each card's when it runs answers on cards. A model that doesn't fit has its answers taken as recorded, not run again, and the node logs it once with both numbers and goes on with the other models' answers. It looks again only when it starts again, and its reports name the model (see "Reports" under following a chain). `--trust-answers` is `--check-answers none`, for a machine that can't run the models. `replay` then says the answers weren't run again, and a following node's log and reports say so too (see "Reports" under following a chain). A following node's log counts the answers it has run again since it started.

**Several cards.** `cards` (or `--lane-cards`) names the places that each keep a copy of a model: `"all"` is every graphics card, `"0,2"` two of them, `"0+1,2+3"` two copies split over two cards each, and `"processor"` a copy on the processor, which can stand beside cards. `neuron-llm cards` lists what the machine has, and a card that isn't there stops the node when it starts. Each copy has its own thread and takes its own batch of up to 16 requests from one queue, oldest first, so a long answer on one card holds up nobody on another. Within a batch, the answers go to the next block together once the longest is done. Replay and following nodes spread the answers they run again over the same places. Which card wrote an answer can't be told from it, because the bytes are the same.

- A model is put on every place in the list when it gets its first request, and stays there. A card without room for it is left out for that model, and the log says so. A card that runs several models needs room for all of them.
- **A second look.** An answer one of the node's own cards wrote is read again on a different card before a block holds it: every answer while a card is idle (`second_look_idle`), and about one in ten while every card is busy (`second_look_busy`). Each pick is a draw from a secret the node makes at its start, so nobody can tell which will be read. The reading card is never the writer. If the second reading finds a wrong word, the answer is dropped, the request is written again, the writing card isn't used again until a restart, and its other finished answers that weren't read again are read before a block can take them. A node with one card has no second card to read on, says so in its log and in `getLaneQueue`, and works as before. `getLaneQueue` gives `secondLook`: `hasSecondCard`, `read` (answers read again), `wrong` and `cardsOut`; the log has a line for each batch read and a warning for each card taken out. An answer is read on the card that is free first, so a busy second card delays it. An answer already in a block when its writer is found wrong isn't taken back.
- A card that fails hands its batch to another, and the node doesn't use it again until it restarts. With none left, requests wait until they expire and are refunded.
- It was tested on one laptop, with its card opened twice beside the processor. How much faster several real cards are hasn't been measured.

**RPC.** `getConversation(address)` (the words, and their text once the node has read the model), `getLaneQueue` (requests waiting, in order), `getAnswerTrace(conversation, requestSlot)` (every pick's fingerprint, for recent answers), `getAnswerProof(conversation, {slot?})` and `getBlockHeaders(slot, {limit?})` (what shows an answer is the chain's, see "Checking one answer"), `getLaneModels` (the models, live and announced), and getBlock's `neuron` field gains `laneRoot`, `added`, `answers` and `expired`. Over the WebSocket, `laneSubscribe(conversation)` sends each word as the engine writes it (`onChain: false`), then the answer with the block it landed in. `cargo run --release --example lane_ask` asks a question this way and times it.

### Checking one answer

```bash
neuron-node check-answer --from http://127.0.0.1:8999 <conversation> [<slot>]
```

This checks one recorded answer completely, with no copy of the chain and no graphics card. `--from` is any node of the chain, or a site that passes `/rpc` and `/sync` on to one. `<slot>` is the block of the answer or of its question, and without it the conversation's newest answer is checked. The node isn't believed. What it gives has to show four things:

- **The chain recorded this answer to this question.** `getAnswerProof` gives the answer with its path to its block's `laneRoot`, and the conversation as it waited, with its path to the `stateRoot` of the block before. The conversation says what was asked, of which model, and where the sampling stood.
- **The chain is the one on Solana.** `getBlockHeaders` gives the headers from there to the first checkpoint after the answer that Solana still lists (the newest eight). Each header names the one before by its hash. The checkpoint is read from Solana itself (`--solana-rpc`, devnet by default). Give `--chain-id` to say which chain you mean. Without it the node's word is taken for that, and anyone can register a chain of their own.
- **The file is the model that was asked.** It is fetched from the node the first time and kept in `~/.cache/neuron/models` (`--models-dir`, `--max-download-mb`), or `--model` names one that is here. Before any of it is run it has to have the fingerprint in the model's account, which is proven in the same state as the conversation. A model added later needs no proof, because its address is made from its file's hash.
- **The model writes this answer.** The text goes through the model once, a layer at a time from the file ([how](../../packages/model/engine/README.md#checking-an-answer-in-one-pass)). Every word has to be the one the model picks, with the recorded ending, sampling state and work fingerprint.

It prints the question, the answer, what they were tied to, and `RIGHT`, or `WRONG` with the first difference. It exits with

| Code | When |
|---|---|
| 0 | The answer is right. With `--no-solana`, that the chain recorded it is the node's word |
| 1 | The answer is wrong, or what the node gave doesn't hold together |
| 2 | It couldn't be checked: no such answer, no connection, another model's file |
| 3 | The answer is right, and Solana has no checkpoint after it yet |

Measured on a laptop (Apple M4 Pro) with Qwen3-4B on a local chain and checkpoints on a local Solana validator. The first check took 26 seconds with fetching the 4 GB file from a node on the same laptop. With the file kept, conversations of 143 and 241 words took just under 4 seconds each, hashing the whole file included, with 0.55 GB of the checker's own memory. When the laptop was short of memory beside the node, it took 6 to 18 seconds. A model has to be read from the disk once for the hash, so a slow disk makes it slower.

A node keeps what proves an answer for `proof_slots` blocks, a day unless set otherwise, and at most 64 MB of questions. The oldest go first. After a restart it can prove only the answers in blocks after the snapshot it started from. A proof in a conversation with room for 2,048 words is about 17 KB of JSON. A header is about 350 bytes, so an answer an hour old takes about 3 MB of headers, and one a day old about 75 MB.

### Starting the lane on a running chain

A chain made without the lane takes it on from a set block. Its genesis, its history and everything in its state stay as they are.

```toml
[upgrades]
model_lane = true
model_lane_from = 5000000   # a slot after the chain's tip (unset: the next block)
```

`[genesis.lane]` and the models' `read_price` and `write_price` are read once, on the start that finds the chain without the lane. The node writes the slot, the rules and the prices to the data dir's `genesis.json` before it makes a block under them, and says so in its log. That can't be undone or changed afterwards, and a neuron-node from before this refuses the data dir.

- Blocks before the slot are what they were, hash included. The block at the slot holds the lane's accounts, and block hashes are `neuron-block-v3` from there on.
- `max_positions` also caps the context of every model added later, so choose it with those in mind. Higher also means a block can hold more work for every node that runs it again.
- Programs go on working. So does the one-step path, beside the lane.
- Nodes that follow the chain have to take the change on before that slot (see "A rule change" under following a chain). Leave them time: a day is about 216,000 slots at a block every 400 ms.
- `big_models` and `wide_models` can't be switched on this way. A model added to the lane doesn't need them.

### Levels: how many times an app's answers are checked

An app picks a level once, and every conversation it opens carries it. The level is a byte of the conversation account (offset 116, `Conversation::level`), so anyone can read it, and a conversation that has none reads as level 1.

| Level | Before a block holds the answer |
|---|---|
| 0 | It is used as the card that wrote it sent it, except for a secret share the node reads again on one of its own cards (the same draw as the second look: `second_look_idle` while a card is idle, `second_look_busy` while all are busy). Nothing a writing machine can see says which answers are in the share. A level 0 answer is never handed to another machine, and a machine's level 0 answer that isn't read again isn't counted right for its key. |
| 1 | A card other than the writer reads it again, every time, before it is ready. **Another operator's machine reads it when there is one** (one that is listed, not out, and asked for work with `checks` in the last 5 minutes) and isn't the machine that wrote it; the writer is never offered its own answer. When there is none, this node's own card reads it: a machine's answer on any of the node's cards, the node's own card's answer on another of its cards. Only when no card but the writer works does the writer read its own answer again, as a last resort that isn't a second check (see "A node with one card"). |

How a level 1 check goes. The answer waits `[lane] check_wait_ms` (10 s by default) for a machine to take it with `/sync/work/take` (`checks`: how many it can read now), and the machine then has the time a request of that size gets (`job_ms`, `word_ms`). The machine reads it again as `neuron-node write` reads any answer and sends what it found to `/sync/work/checked`. Right: the answer is ready, and the writing machine is counted right. Wrong, no answer in time, or the machine is taken off the list: this node's own card reads the answer again and decides, so a machine can't make another machine's answer look wrong, and nothing is counted against anyone until the node's own reading says so. A wrong answer found by any reading isn't recorded, the request is written again elsewhere, and its writer loses a chance, as before. A new `neuron-node write` with two or more free cards keeps one of them to read with and sends `checks` in its calls, which a node from before this refuses. A machine with one card only writes.

**A node with one card.** No other card of its own can read the node's own card's answer. A level 1 answer written there waits up to `check_wait_ms` for a machine to read it, and then, as a last resort only, is read again on the card that wrote it. That reading can't catch a fault that is the card's own, only a mistake that isn't repeated, so it isn't a second check and is never counted as one: its log line says it was read on the card that wrote it and is not a second check. An answer found wrong there is written again, and the card stays in use, since no other works. The same goes for a node whose other cards were all taken out. It isn't used unread. The log says so when the node starts, and `getLaneQueue` gives `levelOne`: `hasSecondCard`, `note` (the words above, when there is no second card), `waitMs`, `checkedByMachines`, `checkedByNode` (read again on a card other than the writer), `readOnWritersCard` (read again on the card that wrote it, as the last resort) and `readByNodeAfterWaiting` (answers no machine read in time).

A conversation that names no level reads as level 1. Before the levels slot (or on a chain without levels) a machine's answer to it is read every time by the node, and an answer the node's own cards wrote keeps following the second look shares, so landing this changes nothing on a running chain. From the slot on, a request asked at or after it with no level is level 1 in every respect above (`[lane] second_look_*` apply to level 0 only).

A wrong answer found at either level isn't recorded: the request is written again elsewhere and the machine or card that wrote it loses a chance, as before.

The rule starts from a set slot, like the lane itself:

```toml
[upgrades]
answer_levels = true         # needs model_lane = true
answer_levels_from = 5400000 # a slot after the chain's tip (unset: the next block)
```

The block at that slot makes the program account `levels` (seeds `["levels"]`, `NLLV`, version, slot). An Open that names a level is the same Open with one more byte and that account as its fifth account (`instruction::open_at_level`); until the account exists such an Open fails exactly as an Open of a length the lane doesn't know always did (`Malformed`, same compute units), so a block from before the slot replays to the same transactions root, and every Open without a level is what it was. Lamports sent to the `levels` address before the slot are kept in the account; if an account with data or another owner is there, scheduling is refused. A block before the slot hashes exactly as it did, and a conversation opened without a level has the same bytes as before. The node writes the slot to `genesis.json` before any block is under it, which can't be undone, and a neuron-node from before this refuses the data dir. A following node has to take the change on before the slot (`--accept-upgrades`).

### Adding a model

A chain with the lane takes new models while it runs, if its rules name an `authority`. The old models, the conversations with them and the history stay.

```bash
neuron-node model show model.nllm                           # its address, sha256, size, vocabulary and context
neuron-node model place model.nllm --data-dir D             # copy it to where the node of D looks for it
neuron-node model announce model.nllm --from-slot S --authority key.json --rpc URL [--read-price 100] [--write-price 1000]
neuron-node model upload model.nllm --authority key.json --to URL   # or send it there, once it is announced
neuron-node model retract ADDRESS --authority key.json --rpc URL    # while it isn't live yet
```

1. **Announce.** A transaction signed by the authority says the file's sha256 and length, its prices and the slot it may go live from. The model's address follows from the hash, so the same file has the same address on every chain. The weights aren't in the transaction.
2. **Get ready.** Every node that has the file at `data_dir/models/<address>.nllm` checks it against the hash and prepares it beside the block loop. A following node downloads it from the node it follows, as soon as it is announced. The node that makes the blocks gets it from whoever adds the model: `place` on its own machine, `upload` from any other.
3. **Go live.** The first block at or after that slot made by a node that has the file ready adds the model. It lists the model in `added`, commits to it in its `laneRoot`, and puts every byte of the weights in the chain's state, so the state root covers them. If the file isn't ready when the slot comes, the model waits and the chain doesn't. From the next block on, anyone can open a conversation with it.

**Uploading.** `upload` sends the file in pieces of up to 8 MiB, in order. The authority's key signs each one, over the chain, the model, the piece's place and its sha256, and the node checks the signature before it reads the piece, so nobody else can fill its disk. A piece that is lost is sent again. Cut off, run the same command again: it goes on from what the node has, also after the node restarted. The whole file is then checked against the announced hash like any other, and a wrong one can be sent over. The node takes nothing in unless 2 GiB stay free for the chain's blocks. It needs no shell on that machine, and the key stays off it. `NEURON_FOLLOW_TOKEN` gives the token of a node with `rpc_auth_token`. The route is in [`node/src/upload.rs`](node/src/upload.rs).

`announce` asks the chain first and sends nothing when it couldn't work: the chain has no lane, another key adds models there, or the model's context is longer than `max_positions`.

Nobody can write to a live model's weights, change its prices or remove it. A snapshot holds the hash of an added model and leaves the weights to the file, so it stays small, and a node can't restore without the file (it says which one is missing and where it goes). Instruction 9 of the lane program, SetAuthority, hands the authority to another key (both sign) or gives it up for good. The rules are in [`sequencer/src/added.rs`](sequencer/src/added.rs).

Added models are for the lane only: the one-step path runs the models placed at genesis. A file can be up to 64 GiB, but the model has to be one this neuron-node's engine can run, and today the biggest is Qwen3-4B. `getLaneModels` lists the live models with their prices, context and first slot, the announced ones with whether this node has their file, and the authority.

Rehearsed on 2026-12-17 on the laptop, with a story chain made by the neuron-node from before this change:

| | |
|---|---|
| The chain before | 552 blocks, SmolLM2-360M-Instruct at genesis, no lane |
| The lane | from block 553, with the same genesis. The story went on at its next turn, in a new chapter |
| Adding Qwen3-4B-Instruct-2507 (4,036 MB) | checked and prepared in 11.8 s beside the block loop, and live in the block it was announced for, 1,673. The next blocks came within about a second |
| Asking it | a 17-word question answered in 7.2 s the first time (the model was read then) and a 15-word one, 80 words written, in 5.7 s, while the story went on |
| An operator's copy from before the change | stopped at block 552 and said why. With `--accept-upgrades` it carried on, downloaded the new model by itself and had the same blocks as the chain, all 2,552 it reached |
| Replaying the chain from genesis | 3,038 blocks and 1,018 answers, every one the same, in 6 min 45 s |
| A snapshot | 46 MB |

### Answers written on other machines

A node that makes the blocks can let other machines write answers for it. This is step 1 of [docs/outside-cards.md](../../docs/outside-cards.md), and it has only run on one laptop. The machines belong to operators the node lists by key. Nothing they send is believed: one of the node's own cards reads every answer again before a block holds it. The chain's rules don't change, and nothing in a block says which machine wrote an answer.

```toml
[lane.outside]       # on the node that makes the blocks. Off unless the section is there
keys = ["…", "…"]    # the first list of operators' keys that may take work; the node then keeps its own
invite_key = "…"     # the key that changes that list on the running node (neuron-node invite)
gate_key = "…"       # the key that says which wallets pass the site's gate for lending (POST /sync/work/gate); it never takes work
open = false         # true: any key may take work
chances = 3          # wrong answers before a key gets no more work
write_here = true    # false: this node's cards only read operators' answers again
keep_owners = ["…"]  # owners whose conversations this node's cards keep, such as the story's: never handed out
job_ms = 30000       # a machine's time for a request: this much,
word_ms = 500        # and this much more for each word it may read or write
follow_ms = 2000     # how long a request waits for a machine: for the one that wrote its conversation's last answer, or for any that hosts its model
late_cut_pct = 25    # the share a machine loses for each request it ran out of time with, until made up for
late_floor_pct = 10  # the least share it is ever given
late_recover = 2     # answers in time that make up for one such request
```

```bash
neuron-node write --for http://127.0.0.1:8999 --data-dir D [--key K] [--cards all] [--max-download-mb 8192] [--models A,B] [--list-models]
```

**The machine.** `write` calls the node and never the other way round, so it needs no open port. It needs the chain's models and no copy of the chain.

- A new data dir gets the chain's genesis files from the node, each checked against its hash, as a following node's does. A following node's data dir has them already. A model added since genesis is fetched too, and has to hash to its own address.
- It makes an operator's key on its first start (`operator-key.json` in the data dir, or `--key`), says its address, and signs every call with it. Until the node's operator lets that address in, the machine sends one request to join (`/sync/work/join`, which holds only its address and lets nobody in) and asks for work every 30 seconds. A node without the section gives no work, and the machine stops and says so.
- Before a model is loaded, the machine works out what it needs: its whole file in memory, about as much again for each copy that runs on the processor, and on each card its share of the weights with room to work in. The machine's free memory is what it can give now without swapping; a Mac doesn't say, and there a model is let try. A model that doesn't fit is left out and the log says why with both numbers ("model X needs 4.0 GB of free memory to load, and this machine has 2.5 GB free; it isn't offered", or the same for a card), and the machine carries on with the rest. Every other model is read and started before it asks for work, and one that doesn't start isn't offered. `--cards` is as for a node: `all` by default in a build with `--features gpu`, and `processor` in one without. A card that isn't there stops the machine at the start.
- Then every card is checked with every model, on each start, before any work is asked for ([what the check does](../../packages/model/engine/README.md#checking-each-card-on-its-own)). Each card is held to the model's right answers, which the node works out once per model on its processor and serves at `/sync/check/<model>`. The machine keeps them in `checks/` in its data dir for its next start. While the node is still working them out it answers 202, and the machine asks again every 15 seconds and logs that it waits. A node from before this route doesn't serve them, and then the machine works them out on its own processor and logs that it does, which for a big model takes minutes. Answers for another model or another version of the check are refused. A card that fails with one model isn't offered for any. The log names the card and the first thing that didn't match. Each step of a card's check is logged as it starts, and a card that crashes fails, as does one that gives no sign of work for 2 minutes or spends more than 10 minutes on one step, with the step named. If no card passes, the machine stops and says so.
- **Which models.** `--list-models` prints the chain's models, each with its address, the size of its download, the memory it needs on this machine and on each card, and whether it fits, and leaves. `--models A,B` (addresses, separated by commas) makes the machine download, start and offer those and no others. A model that isn't on the chain, or that this machine can't fetch or its cards can't run, stops the machine at the start and is named. Without `--models` it hosts every model the chain has when it starts. A model the chain adds later isn't downloaded or offered until it is added to `--models` and the machine is started again, with the same `--data-dir`: what is already there isn't downloaded again. The log says, once at each start, which models of the chain it leaves out, with their address and size.
- `NEURON_FOLLOW_TOKEN` gives the token of a node with `rpc_auth_token`.
- Ctrl-C finishes and sends what it is writing, then tells the node it is leaving. A second one leaves at once.

**How a request goes.**

1. The machine asks for work when a card is free. It gets its share of the oldest waiting requests for the models it holds: at most 16 for a card, and 64 with one key at a time. A request is the conversation's account as it waits and nothing else.
2. Each comes with a time limit, `job_ms` plus `word_ms` for every word of the conversation and every word the answer may have.
3. Its words go to the node as they are written, and on to `laneSubscribe` as not on chain. Then the answer goes, which is the record a block holds: the words, how it ended, where the sampling stood and the work fingerprint.
4. One of the node's cards reads the answer again in one pass ([how](../../packages/model/engine/README.md#checking-an-answer-in-one-pass)) and compares all four. An answer that is the model's goes to the next block as one written on the node does.

**When it goes wrong.**

- **A wrong answer** is never recorded. It counts against the key and the request goes back in the queue for another card. Readers who were sent its words get the right ones as they are written: `laneSubscribe` sends a word again for a place it had sent one for, and what came after that place no longer stands.
- **At `chances` wrong answers** the key gets no more work. The requests it still holds go to another card, and its machine stops and says why.
- **A machine that still has a request when its time is up** loses it to another card. Its answer isn't taken if it comes later. That is counted as late, and the machine is offered less (below). It is never one of its `chances`.
- **A machine that never got a request** the node gave it (a call lost on the way) gets it again with its next call, or the request goes back in the queue if the machine has no room.
- **A request goes to one key once.** With `write_here = false`, a request that every listed key has lost waits until it expires and is refunded.
- **A node that stops** ends the calls machines hold open for work, so they don't keep it from closing. A machine whose node is away asks again every 5 seconds. A node that starts again has every waiting request back in its queue, and takes no answer to a request it gave out before it stopped.

**What each key did** is in `data_dir/lane-operators.json`: answers that were the model's (`written`), requests lost to the time limit (`late`) and `wrong` answers. It is kept across restarts, so a key that is out stays out. To let one back in, stop the node, take the key's entry out of that file and start the node again. Each reply to a machine carries its own counts, and the machine's log says so when they change.

**What a machine says of its cards** is for the Operators page only, and believed for nothing else. Each call for work says how many cards the machine writes on (`cards`) and, when it knows, their memory (`cardBytes`): the whole memory of each card it writes on, as its driver says, added up. On a Mac, whose cards share the machine's memory, it is the machine's memory, said as `shared`. Where a card's driver doesn't say, or a Mac's memory can't be read, the machine says none. The node keeps what each key last said in `data_dir/lane-cards.json`, writing it when it changes: a call that says no cards keeps the last, and one that says cards without memory keeps no memory. At most 64 cards are kept, and memory that is none or past 64 TiB isn't. The file of a node from before this kept only the counts, and is read as that. A file that can't be read starts with none, and each machine's cards show again once it asks for work. A node from before this refuses a call that says memory, and the machine then asks again without it for the rest of the session. A node from before `checks` is handled the same way for those.

**A machine that ran out of time is offered less.** Each such request is a late request the machine hasn't made up for: it takes `late_cut_pct` percent off the machine's share of the queued requests (the even share every caller gets), down to `late_floor_pct` percent, and never to none, so there is always a way back. Each answer the node takes in time counts toward making up for the oldest one, and `late_recover` of them make up for it, so the share comes back as the machine finishes work and one bad spell is not permanent. A machine that leaves properly, handing its requests back, isn't late and loses nothing. The count of answers still owed is `behind` in `lane-operators.json` and in the `standing` of each reply, and each reply says the share in `sharePct`.

**The routes** are `POST /sync/work/take`, `/sync/work/words` and `/sync/work/answers` on the RPC address, behind the same token as the RPC. They sit under `/sync` with the rest of what another machine asks a node for, and the story's driver passes them on to its node ([apps/api/deploy/README.md](../api/deploy/README.md#answers-written-on-other-machines)). The body is the text the key signed, a heading that names the route and then a line of JSON, with the key in `X-Neuron-Key` and the signature in `X-Neuron-Signature`. The node checks that it lists the key, then the size, then the signature, and only then reads the JSON, which has to name this chain and a time within five minutes of the node's clock. `POST /sync/work/invite`, signed by `[lane.outside] invite_key` and no other key, adds keys to the list or takes them off it, which the node keeps in `lane-invited.json` in its data dir (`neuron-node invite --to URL --key FILE --add ADDRESS --remove ADDRESS`); a key taken off gets no more work and what it held goes back in the queue. The requests to join are kept in `lane-requests.json` (one for each key, at most 200, each for 14 days) and read with `POST /sync/work/requests`, signed by the same key (`neuron-node invite --requests`). `POST /sync/work/link` is a machine saying it belongs to a wallet: the machine signs the call and carries the wallet's signature of words that name the wallet, the machine, the chain and a time (`neuron-node link`); the links are kept in `lane-links.json`. `POST /sync/work/unblock`, signed by the invite key, lets a wallet blocked after three of its linked machines were taken out lend again (`neuron-node invite --unblock WALLET`). `POST /sync/work/gate`, signed by `gate_key` and no other key, says which wallets pass the gate: a linked machine takes work only while its wallet is in a word no more than five minutes old, is let in by itself once when it has asked to join and its wallet passes, and is paused otherwise (docs/outside-cards.md). With `open = true` the list isn't looked at. What goes over them is in [`node/src/outside.rs`](node/src/outside.rs). `getLaneQueue` shows a request as `out` while a machine has it and as `reading` until one of the node's cards has read its answer.

**What it adds.** Reading an answer again on a busy card takes most of the time writing it took (about 85% on the laptop's card, [measured in the design](../../docs/outside-cards.md#what-outside-cards-add)). So with every answer read again, other machines add little room. This step is there to prove the plumbing, and the room comes with a later step.

**Who gets which request.** With `write_here = true`, a conversation whose owner is in `keep_owners` (the story's driver names its story key) is written on this node's own cards and never handed to a machine. Every other conversation, such as a reader's chat, goes to the machines first: while a listed machine that isn't out has asked for work for its model in the last 5 minutes, this node's cards hold the request for `follow_ms` from the first time they look at it, and write it only when no machine has taken it by then. A request a machine took and lost (late, wrong or handed back) is open to the node's cards at once. Reading answers again goes to the machines first too (`check_wait_ms`, above). The trial share, the cut for late requests and `chances` apply as before.

**A conversation's next question goes first to the machine that wrote its last answer,** so its working memory is used again. The node remembers, for each conversation, whether an operator's key or its own cards wrote the last answer (up to 4,096 conversations, the oldest dropped first, nothing kept over a restart). Any other machine, and the node's own cards, are held off from that question for `follow_ms` from the first time it is held, and after that anyone takes it. A first question, a writer whose key is out, and a writer whose latest call doesn't name the question's model hold nothing off. A question whose last answer the node's own cards wrote holds no machine off. Set `follow_ms = 0` to turn the waits off.

**Not in this step,** though the design has them: the card check at the start of `write`, test questions for a new key, the same request written by two operators with a share read again, the public log and the Operators page, and a packaged download. A node that follows another takes no machines.

### Measured

With Qwen3-4B-Instruct-2507 on a local chain, on the laptop's processor (the same laptop as above):

| | |
|---|---|
| A short question (32 words read, 7 written) | in a block 4.6 s after the Ask landed. 3 s of that was reading the model and preparing the engine, once |
| A second turn (17 more words, 8 written) | 0.47 s: the engine kept the conversation's working memory |
| A long question (1,664 words read, 200 written) | 21.2 s. The one-step path took 760 s to read 1,827 words |
| Four questions at once | the first ran alone (24 words in 1.5 s), the other three together (183 words in 4.5 s) and landed in the same block |
| Replaying that chain | 41 blocks in 55 s, 7 answers (2,241 positions) run again and all the same. The slowest block (1,864 positions) took 22.5 s. 8.4 GB of memory at most |

## Tests

- **Basics:** transfers and fees; rejects replays, stale blockhashes and forged signatures; failed transactions pay only the fee; the clock never goes backwards; two sequencers fed the same inputs produce identical blockhashes and state roots.
- **Security regressions** (`sequencer/tests/security.rs`, `node/tests/security.rs`, `node/tests/private_rpc.rs`; each reproduced its finding before the fix): duplicate account keys minting lamports; a 40-key transaction panicking block production; redeployed programs running stale code, and random cache eviction changing results with 600 programs loaded; loader-v3 instructions; extra signatures; reserved accounts; blockhash and genesis-hash commitments; the block compute budget; signature expiry; skipPreflight admitting unsigned 1.4 MB transactions and junk squatting real signatures; rejected transactions in the log; health; RPC limits (batches, scans, concurrency, base58 in and out, memcmp filters, a simulation's accounts), a block made while a large transaction is encoded, hostile inputs, airdrop caps, bounded indexes, genesis safety; bearer-token auth over HTTP, WebSocket and `solana-rpc-client`, CORS and WebSocket origins, WebSocket limits, startup without the sequencer key; credential redaction and `${ENV}` expansion (unit tests).
- **Compatibility:** the exact `neuron_allowance` ELF from `anchor build`, with mainnet's SPL Token and ATA programs: create a mint, create an allowance (Anchor → ATA → System/Token CPIs), fund it, spend $3 within the rules, and get `NeedsApproval` at $12.
- **`sol_infer`:** matches the Rust reference, the bytecode vs syscall cost comparison, a 1M multiply-add call, invalid dimensions failing the transaction (fee still paid), and deterministic results across sequencers.
- **Unit:** matmul exactness at the maximum inner dimension, dimension limits, cost scaling, and state-root sensitivity.
- **Node API** (`sequencer/tests/node_api.rs`): simulation matches execution and commits nothing; per-transaction balances within a block; inner instructions; fees; account scans.
- **Node** (`node/tests`):
  - Replay: restart rebuilds the same state root; a tampered state root, timestamp or transaction is caught, both by `replay` and at startup; a torn last line is dropped; program ELFs are pinned by hash.
  - RPC response shapes: preflight errors, statuses, getTransaction, tokens, filters and simulation; the real `solana-rpc-client` end to end; WebSocket subscriptions.
  - Explorer (`node/tests/explorer.rs`, plus `rpc::tests::block_ranges_follow_agave` for the 500,000-slot cap):
    - getBlock shapes in every `transactionDetails` mode and encoding, with the blockhash recomputed from `neuron`.
    - Empty blocks, genesis, and missing or invalid slots.
    - getBlocks and getBlocksWithLimit, including the limit cap.
    - getSignaturesForAddress ordering, `before`/`until` pagination, the default limit of 1000 and the bad-limit errors.
    - The index surviving a restart, and `tx_history_slots` pruning blocks and the index, down to an empty index.
    - The response bound on full blocks.
  - The local explorer's origins from `node/dev.toml`: CORS preflight and response headers, the WebSocket origin check, and other origins refused (`private_rpc.rs`).
  - Following (`node/tests/follow.rs`): a following node started from a snapshot, and one started from the first block, end on the producer's blockhash and state root, and their data dirs pass `replay`; a changed state root, a dropped transaction and a changed fee each stop the node at that block; a following node that was away past the pruned blocks is told so; the `/sync` routes give only the files the genesis names, keep to their limits and need the RPC token; a report reaches a collector with a signature that checks, and a node that collects none is noticed; a checkpoint is compared with the block here, and a chain id registered on Solana for another chain stops the node; a `/sync` bigger than a neuron-node sends, and blocks that unzip to 100 MiB, are refused with nothing applied. On a chain with the model lane: a following node runs each answer again and its report says so from the first block; one that trusts answers reaches the same block, runs none and says so; started again running them, it counts from where it was, across restarts; a changed word and a changed fingerprint each stop it at the answer's block, and its report names the answer.
  - Checking a share (`node/tests/picked_answers.rs`, with stories260K): a restarted following node counts each answer once; a stop runs none of what is held; what is held is saved with the snapshot, so a crash after it loses none of it, and it is checked after the restart without being counted again; a closed conversation waits its quiet time and extra delay like any other, and replay checks it; a long conversation counts for at most a tenth of a reported step.
  - The model lane (`node/tests/lane.rs`, with stories260K): answers equal the one-step path's for a first turn, a second turn that carries on the kept session and a sampled conversation; fees and balances; the RPC methods and `laneSubscribe`; a restart finds waiting requests; a stalled request expires refunded; a snapshot keeps the tip's lane root; replay runs every answer again and catches a changed word or fingerprint, which a node that trusts answers catches only by the block hash; a follower stops at a changed answer (`node/tests/follow.rs`). The lane program and answers in blocks on their own: `sequencer/tests/lane.rs`.
  - Checking one answer (`node/tests/check_answer.rs`, with stories260K, and stories15M for a model in several accounts): right answers are found right, by their own block and by their question's, and tied to the checkpoint they lead to; a producer that records a changed word, a shorter answer, another sampling state or another fingerprint is found wrong, though every hash in its chain is right; a node that changes any part of a proof or a header, leaves a header out, or gives another answer's proof, another conversation's or another file for the model is caught; a checkpoint of another chain, none yet, and a chain nobody registered; proofs outlast their blocks' transactions and come back for the blocks run again after a restart. Twenty-three deliberate bugs put into the proofs and the check were all caught.
  - Changing a running chain (`node/tests/upgrade.rs`, with stories260K): a chain made without the lane takes it on from a set slot with its genesis and earlier blocks unchanged, across restarts; a slot that has been, and a block too small for a model's context, are refused with the genesis file untouched; a model is announced, waits for its file, ignores a wrong one, goes live and answers as its own weights do; replay, a snapshot and a restart carry both, and a missing file is named; an announcement is taken back; a following node stops before a rule it doesn't have, takes it on with `--accept-upgrades` (while running, too, and for answer levels), gets the new model ahead of time or when a block needs it, and refuses a block that adds a model nobody announced; a model's file is sent to the node in pieces signed by the key that adds models, carries on after a restart, and is taken from nobody else and in no other order. The rules on their own: `sequencer/tests/added.rs`. From JavaScript, with the `model` commands: `packages/lane-client/tests/lane.test.ts`, and from outside through the story's server, `apps/api/models/tests/adding-a-model.test.ts`.
  - Answers written on other machines (`node/tests/outside.rs`, with stories260K): two machines write every answer of a chain whose node only reads them again, one on the processor and one on the card in a build with `--features gpu`, readers are sent each word once, and replay runs every answer again and agrees; the node's cards and a machine share the questions; a machine that stops in the middle of one request and is late with another loses both to another machine, readers get no word twice, and its late answer isn't taken; a changed word (the first, the last, one in the middle) is caught each time and never reaches a block, and the key is out at the third, for a call that was waiting too, and still after a restart; what a machine has no room for, and all that a machine that leaves had, goes back in the queue and isn't counted late; a node that is told to stop ends the calls it holds open at once; reading again finds a changed word, ending, sampling state and fingerprint, and a shortened answer, beside answers left alone; a call from a key that isn't listed, with another key's signature, changed after it was signed, signed for another route or chain, or made long ago is refused; a card that fails its check at the start gets no requests and the others write them all; a machine whose cards all fail stops and asks for no work; a machine checks its cards against the right answers its node serves, runs nothing on its processor for them and keeps them for its next start; answers served for another model are refused and worked out on the machine; a node that doesn't serve them has the machine work them out itself; a model too big for the machine's free memory is left out with both numbers and the rest are offered; the node keeps how many cards each machine says it writes on and their memory, keeps no memory a call doesn't say or that isn't a sane number, and reads the counts a node from before kept; a machine whose node refuses a call that says its cards' memory asks again without it and keeps writing. A card that writes or rereads wrong, crashes, stops responding or takes too long over a step during that check, with the step named, and right answers for other sessions refused: `packages/model/engine/tests/card_check.rs`. Reading on a pool of cards, and a card that fails in the middle of it: `packages/model/engine/tests/pool.rs`.
  - `settlement_e2e` (ignored by default): init (upgrade authority only), posting, restart and resync, and the program's WrongParent and SlotNotIncreasing errors.
- **JS smoke** (`node/tests/smoke.cjs`): requestAirdrop + confirmTransaction, sendAndConfirmTransaction, createMint/getOrCreateAssociatedTokenAccount/mintTo/getAccount, getTransaction logs and inner instructions, a failing transfer's preflight logs, simulate, getProgramAccounts, onLogs, Anchor (`neuron_allowance` `.rpc()`, `AnchorError` NeedsApproval, `emit_cpi!` events), explorer calls (`getBlock`, `getParsedBlock`, `getBlockSignatures`, `getBlocks`, getBlocksWithLimit, `getSignaturesForAddress` with `before`/`until`, `getParsedTransaction`, the `neuron` field and an empty heartbeat block), then `replay`.

## Not yet (next milestones)

1. **Fraud proofs:** `replay` re-executes from genesis today; next is proving a single disputed block against a posted state root. The bridge is built ([`neuron_bridge`](../../programs/neuron_bridge/README.md)), so this is what makes its withdrawals trustless rather than trusted-sequencer.
2. **Bridge follow-ups:** a proof buffer for rollups past 262,144 accounts (proofs deeper than 18 levels don't fit one transaction), and closing relayed `Deposit` records and old claims to return rent.
3. **RPC gaps:** versioned (v0) transactions and address lookup tables, parsed (jsonParsed) account and instruction data, memo parsing in getSignaturesForAddress, token balances in transaction meta, and history beyond what's in memory (pruned slots are only in the block log and its archives).
4. **More `sol_infer`:** whole layers and the classifier run natively (`sol_infer_layer_i8`, `sol_infer_classify_i8`), and SmolLM2-360M-Instruct runs on them. SmolLM2-1.7B-Instruct runs on a local chain with `big_models` (above); the live chain doesn't have it. Next the GPU path (Tier 3).
5. **In-rollup program deploys:** v0 deploys programs at genesis/admin level only, and refuses top-level loader-v3 instructions. The program cache already follows deploys, upgrades and closes (including by CPI), so enabling them is mostly a policy decision (who may deploy, and fees for it).
