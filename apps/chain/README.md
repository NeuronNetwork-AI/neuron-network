# Neuron Network's chain

Neuron Network's chain is an AI chain built on the SVM. Solana programs run on it unchanged, open models answer questions in its blocks, anyone can check every block and every answer, and its checkpoints are posted to Solana. `neuron-node` is the program that makes it, follows it, checks it and writes answers for it.

It runs on the same engine as Solana (Anza's `solana-svm`), and adds calls that let a program run a language model. The sequencer makes a block every 400 ms, and every following node runs each one again. `sequencer/` is the chain's rules, `node/` is the program, and `programs/` holds the programs in its first block. How it fits with the rest is in the [root README](../../README.md#architecture).

## Find your task

| I want to | Go to |
|---|---|
| Know what is checked, and by whom | [How the chain is verified](#how-the-chain-is-verified) |
| Run a copy of the chain and check every block | [Following a chain](#following-a-chain) |
| Check one answer, without a copy | [Checking one answer](#checking-one-answer) |
| Write answers on my graphics card | [Answers written on other machines](#answers-written-on-other-machines), and the [operator package](deploy/operator/README.md) for downloads and Docker |
| Run a chain of my own | [Running a chain](#running-a-chain) |
| Switch on a new rule, or add a model | [What can't be undone](#what-cant-be-undone) first, then [the model lane](#the-model-lane) |
| Build an app on the chain | [The chain's rules](#the-chains-rules) and [Differences from Solana's RPC](#differences-from-solanas-rpc) |
| Change the code | [Build and test](#build-and-test) |

The live chain is run from the [deploy guide](../api/deploy/README.md). `neuron-node <command> --help` lists every option with its default.

To get `neuron-node`, [download it](deploy/operator/README.md#download), or build it in `apps/chain` (on Linux that needs clang). It is then `apps/chain/target/release/neuron-node`:

```bash
cargo build --release --locked -p neuron-node        # add --features gpu to use graphics cards
```

## How the chain is verified

- **The sequencer makes the blocks, and anyone can check every one.** Every commitment level is the sequencer's view. A request it leaves unanswered expires and is refunded.
- **Checkpoints on Solana fix the chain's history.** The sequencer signs each one, and the [settlement program](../../programs/neuron_settlement/README.md) keeps them in one line. Fraud proofs, which let anyone challenge a checkpoint on Solana, are next. Withdrawals over the [bridge](../../programs/neuron_bridge/README.md) are paid against these checkpoints after a challenge period.
- **A following node that finds a wrong block stops,** and says so in its log and its report. It has no say over which blocks the sequencer makes.
- **An operator's report shows which key signed it.** The values in it are public, so that the work was done is the operator's word.
- **A copy that starts from a snapshot takes it as given** until the first checkpoint on Solana that matches after it.
- **A node that takes answers as recorded applies them unchecked** (`--trust-answers`, or no room for the model).
- **How many answers are read again before their block** depends on the app's [level](#levels-how-many-times-an-apps-answers-are-checked).
- **Fees on the test network** are the model lane's prices and what a multiply-add costs (`MACS_PER_CU`). Mainnet's are set before mainnet.

## What can't be undone

Read this before you change `[upgrades]` in a chain's config.

- **A rule that is switched on stays on:** `post_quantum_keys`, `model_lane`, `answer_levels` and `bigger_models`. The node writes it to `genesis.json` at its next start. Taking it out of the config later changes nothing.
- **An older `neuron-node` then refuses the data dir.** The way back is a copy of the data dir from before.
- **`post_quantum_keys` starts with the very next block.** The others can wait for a slot you name, and should: everyone who follows the chain has to take the change on before it.
- **`big_models` and `wide_models` are set when a chain is made.**
- **The lane's rules and prices are read once,** on the start that switches the lane on. With no `authority`, no model can ever be added. `max_positions` caps the context of every model added later.
- **A live model can't be changed, repriced or removed** by anyone.
- **The genesis is fixed when the data dir is made,** by the first start or by `neuron-node info`. Another genesis is another chain, in a new data dir.

## Following a chain

A following node makes no blocks. It gets another node's blocks, runs every one again, and stops at the first that gives another result. Whoever runs one is an operator.

```bash
neuron-node follow --from https://neuronnetwork.dev --chain-id 1 --data-dir D
npm run chain:follow -- --from http://127.0.0.1:8999     # from this repo: a release build, with its copy in ./operator-data
```

- `--from` is a node's RPC address, or a site that passes `/sync` on to one. If that node has an `rpc_auth_token`, put it in the environment as `NEURON_FOLLOW_TOKEN`.
- **Give `--chain-id`.** Without it the followed node says which chain on Solana is its own, and anyone can register one.
- The first start downloads the genesis file, the programs, the models and the newest snapshot, 8 GB at most (`--max-download-mb`). Each file has to match its hash. If it is cut short, run it again in the same data dir.
- Ctrl-C saves a snapshot, and the next start carries on from there. To update, start the new version with the same command.
- It keeps three snapshots, and about 1 GB of old blocks (`--keep-blocks-mb`; 0 keeps them all).
- `--rpc-addr` serves the copy over JSON-RPC. It takes no transactions. Another node can follow it from there.

**What it checks.** Each block's state root, blockhash, parent and time, and each transaction's error, fee and whether it ran. Once a minute, when it has caught up, it reads the chain's newest checkpoint from Solana itself (devnet, or `--solana-rpc`) and compares. `--no-solana` turns that off.

**Which answers it runs again** (`--check-answers`). `auto`, the default, runs every one while the node keeps up and fewer when it falls behind. The others are `all`, a share such as `1/20`, and `none` (the same as `--trust-answers`). A share is picked with a secret the node makes at each start, a whole conversation at a time. It is run once the conversation has been quiet for 10 to 20 minutes, or after a little over an hour at most, so a wrong answer can be found that much later than its block. `snapshots/held-<slot>.bin` names the conversations picked, so keep it to yourself ([why](../../docs/checking-answers.md)).

To run answers again, the node keeps the model's whole file in memory, and about as much again when it runs on the processor: for Qwen3-4B, 4 GB with a card and about 8.1 GB without one. If a model doesn't fit in the machine's free memory, or on its cards, beside the models the node already said it would run, its answers are taken as recorded. The log and the reports say so. The node looks again when it next starts.

**Which models it runs** (`--models A,B`, or `lane.models` in the config). By default a node runs every model added since genesis. Given a list of addresses, it runs those and the genesis models, and keeps their files. For any other model it downloads only its outline (`models/<address>.leaves`, 32 bytes for each 10 MiB of the file), takes its answers as recorded and names it in its reports from the start. It still agrees on every block, because the chain's state holds the hash of each piece of the weights, not the bytes. If a transaction reads a piece of a model it doesn't hold, it downloads that piece from the node it follows, checks it against its hash and keeps it in `models/<address>.pieces/`. `replay --models` works the same way. A node that makes blocks with `--models` leaves the other models' requests to operators' machines (`[lane.outside]`): its own cards never write or read them. `neuron-node models --job check` shows the models this machine can check; give the ones you pick to `--models`. The choice isn't kept in the data dir: give it at each start, or put it in the config. A model the chain adds later is run only once you name it.

**Reports.** On its first start the node makes a key, `operator-key.json` in the data dir (or give one with `--key`). Once a day, within half an hour of midnight UTC or when it next has caught up, it signs a report and sends it to `/feed/operators` at the address it follows (`--report-to`). The report is about the last block of the day before, so it doesn't show when your computer was on ([why](../../docs/checking-answers.md#what-a-report-shows-of-its-operators-day)). It holds the key's address, the chain, that block, the day the copy started and from which block, how many blocks and answers it has run again, the last checkpoint that matched, a block that differed or what stopped it from checking, the models whose answers it takes as recorded, the program's version and the day. It never holds text from your computer: no path, user name or error message ([what it may hold](../../docs/checking-answers.md#what-a-report-may-hold)). With a share, the count of answers is rounded down, so that it doesn't show which were picked. The [Operators page](https://neuronnetwork.dev/operators/) shows a new key as Pending, and lists it once the day of its first matching report is over, which takes up to two days. A block that differs is reported at once. `--no-report` sends none.

**Linking it to a wallet.** Link it on the Operators page with `neuron-node link --data-dir D`, as for a machine that writes answers. It checks the chain either way; the page marks it as not linked until the day after it is. On a machine that also writes answers, give `follow` the key the writer made (`--key <the writer's data dir>/operator-key.json`), so both jobs are one machine with one link.

### When a following node stops

| The log says | What to do |
|---|---|
| A block `doesn't re-execute to what the followed node recorded`, or `Solana has another block` | The result differs. The log names the block and what differs, and the node sends a report of it. It gives nothing more to nodes that follow it |
| `this machine can't check slot …` | It didn't stop. Something is wrong on this computer, and the line says what, with the model's file or the card's error. The node tries again by itself, and the Operators page shows "Can't check here" until it can |
| `the followed chain has … from slot …, and this copy doesn't know of it` | The chain has a new rule. Update `neuron-node` if it is older, then start with `--accept-upgrades` |
| A rule `can't be taken on any more` | The copy went past the rule's first block without it. Start again in a new data dir |
| `this copy was away too long` | The other node no longer has the blocks it needs. Start again in a new data dir |
| `registered for the chain with genesis …` | Check `--from` and `--chain-id`, then start again in a new data dir |
| A model `which this neuron-node can't run` | Update `neuron-node` and start again |
| `more than this node may download`, or `more than is left of the download limit` | Raise `--max-download-mb`. On a writing machine it covers all chosen models together. A model's file can also be put where the log says |

`--accept-upgrades` takes on every rule the followed chain has set to start later, now and while it runs. It can't be undone in that copy. Each time, connections to the copy's RPC are closed.

`neuron-node replay --data-dir D` runs a whole data dir again, from its first block or, once old blocks are deleted, from its oldest snapshot. It ends with code 1 at the first difference.

## Checking one answer

This checks one recorded answer completely, with no copy of the chain and no graphics card.

```bash
neuron-node check-answer --from https://neuronnetwork.dev --chain-id 1 <conversation> [<slot>]
```

`<slot>` is the block of the answer or of its question. Without it, the newest answer is checked. Nothing the node at `--from` says is taken on trust. What it gives has to show that:

1. the block holds this answer to this question;
2. the block leads, header by header, to a checkpoint that Solana lists (it keeps the newest eight);
3. the file is the model that was asked. It is fetched the first time and kept in `~/.cache/neuron/models` (`--models-dir`, or `--model` for a file you have);
4. the model writes these very words, with the same ending, sampling state and work fingerprint.

Without `--chain-id`, which chain it is stays the node's word, and anyone can register a chain of their own.

| Exit code | When |
|---|---|
| 0 | The answer is right. With `--no-solana`, that the chain recorded it is the node's word |
| 1 | The answer is wrong, or what the node gave doesn't hold together |
| 2 | It couldn't be checked: no such answer, no connection, another model's file |
| 3 | The answer is right, and Solana has no checkpoint after it yet |

**Check it within a day.** A node can prove an answer for `[lane] proof_slots` blocks, 216,000 unless set otherwise, and for less when it has over 64 MB of questions to hold. After a restart it proves the answers in blocks after the snapshot it started from. An answer a day old takes about 75 MB of headers.

With Qwen3-4B on a laptop (Apple M4 Pro) a check took about 4 seconds and 0.55 GB of memory, once the 4 GB file was there. A slow disk or little free memory makes it slower.

## Answers written on other machines

A node that makes blocks can let other people's machines write its answers. The chain's rules don't change, and no block says which machine wrote an answer. The design is in [docs/outside-cards.md](../../docs/outside-cards.md).

### On the machine that writes

```bash
neuron-node models --for https://neuronnetwork.dev --data-dir D   # test this machine: what it has, and which models it can run
neuron-node write --for https://neuronnetwork.dev --data-dir D --models A,B
```

It needs the models it writes with, and no copy of the chain. It calls the node, so it needs no open port. For a node with an `rpc_auth_token`, put the token in the environment as `NEURON_FOLLOW_TOKEN`.

- **Its key.** The first start makes `operator-key.json` in the data dir (or give one with `--key`) and prints its address. Keep the data dir: the node knows this machine by that key. A following node's data dir works too.
- **Being let in.** The machine asks to join, with nothing but its address, and asks for work every 30 seconds until it is let in. A node that takes no machines says so, and the machine stops.
- **What it says about your machine.** Each call for work also says how many cards it writes on and their memory. On a Mac that is the machine's own memory. The public Operators page shows this beside the key, and it is used for nothing else.
- **Which cards.** `--cards` is `all`, a list such as `0,2`, or `processor`. The default is `all` in a build with `--features gpu` and `processor` in one without. A card on the list that the machine doesn't have stops it at the start.
- **Which models.** You choose them, and the machine downloads and serves those and no others, whatever the node lists.
  - `neuron-node models` tests the machine. It first says what it found: each card with its memory, the machine's memory, and whether it is sealed (an Intel TDX or AMD SEV-SNP machine with an NVIDIA card in confidential mode, as the machine says; nothing is proven yet). Then it shows the chain's models with their addresses, their names on the site's list when `--for` is a site that has one, their sizes, the memory each needs, whether this machine can write answers with each and check the chain with each (on the processor, as `follow` does), and which are chosen. Only a sealed machine gets a line for private questions. With a site's list, the models it doesn't have aren't shown. `--job write`, `--job check` or `--job both` shows only the models the machine can run for that job. `--choose A,B` puts these in place of the models chosen for writing before. A machine that only checks the chain keeps no choice: give its models to `follow --models A,B` ([which models it runs](#following-a-chain)). `write --models A,B` does the same at every start it is part of, so a command kept in a script or a container decides each time. Leave `--models` out of it after the first start if you want to choose with `neuron-node models`. `write --list-models` shows the same list.
  - The choice is kept in `chosen-models.json` in the data dir, and is taken on at the next start. A model the chain adds later is named in the log at each start, and never downloaded until you choose it.
  - A new machine with no choice shows the list and stops, having downloaded no model.
  - A machine from before choices were kept goes on with the models it already holds, and keeps those as its choice. There is nothing to do. One that doesn't fit in memory on a start is left out of that start only.
- **What it may download.** The files of all chosen models together may take 8 GB (`--max-download-mb`), and 2 GB of the disk stay free. A file is put in its place only once its hash is checked, and what is left of a download that was cut off is deleted before the room is measured. A chosen model that is over either, doesn't fit in memory, or that the chain no longer has, is left out with the reason in the log, and the machine serves the others. A download that fails because the network or the node is down is tried three times in all. After that the model is left out until the machine is started again. The machine stops when none is left. The file of a model you no longer choose stays on the disk until you delete it from `models/`, and `neuron-node models` names it, unless a following node shares the folder and may still use it.
- **The check at the start.** Every card is checked with every model, on each start, against right answers from the node ([how](../../packages/model/engine/README.md#checking-each-card-on-its-own)). A card that fails with one model is used for none. The log names it and what didn't match. If none passes, the machine stops. This can take minutes for a big model: the node may be working the answers out, and with an older node the machine works them out itself.
- **Stopping.** Ctrl-C finishes and sends what it is writing. A second one leaves at once.

A machine with two or more free cards keeps one of them to read other machines' answers again. It is never given its own.

| What happens | What it means for the machine |
|---|---|
| An answer differs from the model's | It is never recorded, and it counts against the key. After three the key gets no more work, and the machine stops and says why |
| A request goes unanswered past its time | It goes to another card, and a late answer is refused. The machine loses a quarter of a full share for each such request, down to a tenth. Two answers in time make up for one |
| It leaves with Ctrl-C | Nothing is lost. What it hadn't finished goes to another card |
| The node is away | It asks again every 5 seconds |

A request has 30 seconds, and half a second more for each word it may read or write. All these numbers are a node's defaults (below).

### On the node that gives out work

```toml
[lane.outside]       # off unless the section is there
keys = ["…", "…"]    # the first machines that may take work. Read until the node has a list of its own
invite_key = "…"     # the key that changes that list while the node runs (neuron-node invite). It never takes work
gate_key = "…"       # the key that says which wallets may lend a machine. It never takes work
site = "https://…"   # the site whose words link a machine to a wallet. Without it, no machine can be linked
open = false         # true: any key may take work, and the list is ignored
chances = 3          # wrong answers before a key gets no more work
write_here = true    # false: this node's cards read answers again and write none
keep_owners = ["…"]  # owners whose conversations stay on this node's cards, such as the story's
job_ms = 30000       # a machine's time for a request: this much,
word_ms = 500        # and this much more for each word it may read or write
follow_ms = 2000     # how long a request waits for a machine before this node's cards take it
late_cut_pct = 25    # the share a machine loses for each request it was late with
late_floor_pct = 10  # the least share it is ever given
late_recover = 2     # answers in time that make up for one late one
```

A node that follows another takes no machines, and says so.

**Let a machine in or take it out,** with no restart, from any computer that has the invite key:

```bash
neuron-node invite --to URL --key INVITE_KEY.json --requests          # who has asked to join
neuron-node invite --to URL --key INVITE_KEY.json --add ADDRESS
neuron-node invite --to URL --key INVITE_KEY.json --remove ADDRESS    # what it held goes to another card
neuron-node invite --to URL --key INVITE_KEY.json --unblock WALLET    # a wallet that lost three machines
```

Use HTTPS. Requests to join are kept for 14 days, 200 at most.

**Let a key back in after its wrong answers.** If the machine is linked to a wallet, use `--unblock`. If not, stop the node, take the key's entry out of `lane-operators.json` in the data dir, and start the node again. A restart alone doesn't do it.

**Who writes what.** A conversation of one of `keep_owners` is never given to a machine. Any other goes first to a machine that has its model and has asked for work in the last 5 minutes, and a follow-up goes first to the machine that wrote the last answer. After `follow_ms` this node's cards take it. A request a machine gives back, is late with or answers wrong goes to the next one that can take it at once. With `write_here = false` nothing is kept back, and a request that no machine can take waits until it expires and is refunded.

**What a reader sees.** Words are sent on while a machine writes them, marked as not on chain. If the answer turns out wrong, the right words replace them.

**Machines linked to a wallet** get work as long as `gate_key` has said, in the last five minutes, that the wallet passes ([the rules](../../docs/outside-cards.md#linking-a-machine-to-a-wallet)).

The node keeps all this in `lane-*.json` in its data dir. If `lane-operators.json`, `lane-invited.json` or `lane-links.json` can't be read, the node doesn't start. If `lane-gate.json` can't be read, linked machines wait until the gate speaks again.

Next: test questions for a new key, and giving one request to two operators.

## Running a chain

In `apps/chain`:

```bash
neuron-node --config node/dev.toml [--data-dir D]     # a chain for development (npm run chain:node builds and runs it)
neuron-node info --config node/dev.toml               # its genesis blockhash, state root and rules
```

Point any Solana client at `http://127.0.0.1:8999`. The WebSocket is on the next port, 9000.

[`node/dev.toml`](node/dev.toml) explains the basic settings: addresses, block times, access, the genesis, checkpoints and the bridge. Add these to it as needed:

```toml
[storage]                    # without this section a restart runs every block since genesis again
snapshot_every_slots = 1000
snapshots_keep = 3
archive_max_bytes = 0        # 0 keeps every block. Otherwise the oldest go, past this size

[[genesis.models]]           # a language model in the first block, which nobody can change
path = "model.nllm"
address = "…"
program_id = "…"             # one of the genesis programs
authority = "…"              # recorded as the model's authority, which can't change it
```

`[upgrades]` and the settings for models on the lane are [below](#the-model-lane).

- **Keep the RPC private.** It listens on 127.0.0.1, and browsers are refused unless `rpc_cors_origins` lists them. Anywhere else, set `rpc_auth_token`, or put it behind a proxy you control. `/health` stays open.
- **Use separate keys** for the faucet, the genesis funds, the checkpoints and the bridge's relayer. The faucet's key signs for anyone who asks, so it must not be the treasury's.
- **Keep the clock right** (NTP). A block's time is this machine's clock. It never goes backwards, and nothing limits how far ahead it can be.
- **Set `tx_history_slots`** on a chain that runs for long. Without it every transaction stays in memory. With it, the RPC forgets older ones. Keep it well above the longest time Solana may be out of reach, because checkpoints need the block of the last one. If that block is gone, the node posts no more checkpoints and the log says so. `node/dev.toml` suggests 432,000, about two days.
- **A snapshot doesn't hold a model's weights.** The files in `models/` belong with the data dir. If one is gone, the node says which and where it goes.
- **If making a block fails,** the process ends with code 70, and nothing of that block is kept. Have something start it again. It carries on from the last good block.
- **A restart checks what it runs again** and refuses to start on any difference. A last line that was cut off is dropped.
- **`/health` answers 503** when no block was made for three times `empty_block_ms`.

### Checkpoints on Solana

1. Fill in `[settlement]`. If the node can't read `sequencer_keypair` it doesn't start (`--no-settlement` runs it without).
2. Register the chain once, with the settlement program's upgrade key: `neuron-node init-settlement --config C --admin KEY.json`. If the data dir is on another machine, add `--genesis-blockhash` and `--genesis-state-root`.
3. The node then posts a checkpoint every `every_blocks` blocks. A slow Solana never holds up a block.

Your Solana provider's API key belongs in the environment (`${NAME}` in the config). The log shows `***` for it. The node builds on a checkpoint when it is one of its own blocks, and refuses any other.

**The bridge's relayer** (`[bridge]`, off with `--no-bridge`) needs `[settlement]`, and money of its own from the genesis, because it pays for new token accounts. Its key has to be the one the [bridge](../../programs/neuron_bridge/README.md) was set up with.

## The model lane

On a chain with the lane, asking a model is one transaction, and the whole answer is in a later block. The node's engine writes it while blocks keep coming. With Qwen3-4B on a laptop's processor, a 32-word question was answered in 4.6 seconds, and a follow-up in about half a second. The design, the fees and the RPC calls are in [docs/model-lane.md](../../docs/model-lane.md), and the instructions and the accounts' bytes in [`sequencer/src/lane.rs`](sequencer/src/lane.rs).

```toml
[upgrades]
model_lane = true
answer_levels = true         # "Levels" below

[genesis.lane]               # the chain's rules, fixed once the lane starts
expiry_slots = 3000          # a request waiting longer than this many blocks is refunded in full
max_positions = 4096         # words read plus words written that one block's answers may hold
authority = "…"              # the key that may add models. Without it none can ever be added

[[genesis.models]]           # as above, and:
read_price = 100             # lamports for each word a request reads
write_price = 1000           # lamports for each word its answer writes

[lane]                       # how this node runs the engine: not part of the chain's rules
gpu = false                  # true: the first graphics card (a build with --features gpu)
# cards = "all"              # several cards ("Several cards" below)
cache_mb = 2048              # conversations' working memory kept between turns
max_rows = 256               # the most words the engine takes through a model at once
proof_slots = 216000         # for how many blocks an answer can be proven
check_answers = "auto"       # which recorded answers a restart runs again, as for a following node
trust_answers = false        # true: none
second_look_idle = "all"     # level 0 answers read again before their block, while a card is idle
second_look_busy = "1/10"    # the same, while every card is busy
check_wait_ms = 10000        # how long a level 1 answer waits for another machine to read it
# oldest = "0.2.0 from 2027-01-15"  # machines on an older neuron-node get no work from that day (UTC)
```

These are the defaults, except for the two switches and the authority, which are off unless set.

An answer costs read price × the words since the last answer, plus write price × the words written. That is burned, like transaction fees. The rest of what the question held stays in the conversation for the next one, and Withdraw or Close gives it back.

Every node runs the answers again, so a higher `max_positions` asks more of all of them.

**Several cards.** `cards = "0,2"` puts a copy of each model on two cards, `"0+1,2+3"` splits two copies over two cards each, and `"processor"` puts one on the processor. `neuron-llm cards` lists what the machine has, and a card the machine doesn't have stops the node at the start. A model stays on every card in the list once someone has asked it, so a card needs room for all of them. A card without room is left out for that model. A card that fails, or is caught writing a wrong answer, is left out until the node restarts, unless it is the last card. Its answers that are in a block already stay there. When no card is left, requests wait until they are refunded.

### Levels: how many times an app's answers are checked

An app picks a level when it opens a conversation, and anyone can read it there. With none, it is level 1.

| Level | Before a block holds the answer |
|---|---|
| 0 | A secret share is read again on one of the node's own cards (`second_look_idle`, `second_look_busy`). The rest are used as the card sent them |
| 1 | Every answer is read again on a card that didn't write it: another operator's machine if one takes it within `check_wait_ms`, otherwise one of the node's own. If a machine says "wrong", the node's own card decides. If the node's own card wrote the answer and reading it again ends in an error, the answer is used as it is, and the log says so |

A wrong answer is never recorded. It is written again somewhere else.

**On a node with one card, level 1 can fall back to that card.** If no other machine reads the card's answer in time, the card reads it again itself. That can't find a fault of the card, so the log and `getLaneQueue` don't count it as a second check.

Before a chain has levels, the node's own cards read every machine's answer again, and the second look shares go for the node's own answers.

To start levels on a running chain, set `answer_levels = true` and `answer_levels_from = <slot>`, a later slot than the chain's newest block. Without a slot it is the next block. [It can't be undone](#what-cant-be-undone), and following nodes need `--accept-upgrades` before that slot.

### Starting the lane on a running chain

The chain keeps its genesis, its history and its state. **It can't be undone.**

1. Read [What can't be undone](#what-cant-be-undone), and keep a copy of the data dir.
2. Set `[genesis.lane]`, with the `authority` and a `max_positions` as long as the longest context a later model should have. Set each model's prices.
3. Set `model_lane = true` and `model_lane_from = <slot>`. Leave those who follow the chain time to restart with `--accept-upgrades`: a day is about 216,000 slots at a block every 400 ms. Without a slot it is the next block.
4. Start the node. It writes the slot, the rules and the prices to `genesis.json`, and its log says so.

Programs go on working, and so does the old way of running a model, step by step in transactions.

### Adding a model

A chain with the lane takes new models while it runs, if its rules name an `authority`. Do this where that key is. It never has to be on the node.

```bash
neuron-node model show model.nllm                                    # its address, hash, size and context
neuron-node model show --json model.nllm > facts.json                # the same as facts, to announce it where the file isn't
neuron-node model announce model.nllm --authority KEY.json --rpc URL [--from-slot S] [--read-price 100] [--write-price 1000]
neuron-node model announce --facts facts.json --authority KEY.json --rpc URL [...]   # the same, without the file
neuron-node model upload model.nllm [--authority KEY.json] --to URL  # to the node that makes the blocks, or:
neuron-node model place model.nllm --data-dir D                      # if that node is on this machine
neuron-node model retract ADDRESS --authority KEY.json --rpc URL     # take it back, before it is live
```

1. **Choose the prices.** They can't be changed once the model is live.
2. **Announce it.** Always give `--rpc`: its default is port 8899, and a node's is 8999. The command sends nothing if another key adds models there, or if the model's context is longer than `max_positions`. It picks the slot by itself from the chain's pace: twice the time the file takes to download at 10 MB/s, and at least an hour, so everyone who follows the chain has time to get it. It prints that slot and about when it is in UTC before it sends. If the chain's pace can't be read, it sends nothing and asks for `--from-slot S`, which also sets the slot by hand at any time. If the chain's rules at the slot refuse the file, as they do a file that needs [bigger models](#bigger-models) before they start, it says so first, then announces the model, which waits for them ([docs/model-lane.md](../../docs/model-lane.md#the-slot-a-model-goes-live-from)). The computer with the key needn't have the file: `--facts` announces it from what `model show --json` printed where the file is, and sends the same announcement ([docs/model-lane.md](../../docs/model-lane.md#announcing-from-the-facts)).
3. **Send the file.** If the upload is cut off, run it again: it goes on from there. The node needs room for the file and 2 GiB more. A node with an `rpc_auth_token` needs it in `NEURON_FOLLOW_TOKEN`. Without `--authority` the file can be sent from any machine that has it, once the model is announced. The node then keeps it only if the whole file is the announced one, and takes one such sender at a time ([docs/model-lane.md](../../docs/model-lane.md#sending-a-file-without-the-key)).
4. The model goes live in the first block from slot `S` on for which the node has the file ready. If the file is late, the model waits and the chain doesn't.

Following nodes download the file by themselves, up to `--max-download-mb` (8,192 by default). The same file has the same address on every chain. A file can be up to 64 GiB, and the chain's rules at the slot have to take its shape: before [bigger models](#bigger-models) start, the biggest they take is Qwen3-4B. A node keeps a model's file only if it runs the model (`--models`), and no node keeps its weights in memory for the chain. Added models are asked through the lane, and programs can't run them step by step.

The authority can be handed to another key, or given up for good, with instruction 9 of the lane's program.

### Bigger models

Qwen3-8B, 14B and 32B are past the sizes the chain took at first, and have an output layer of their own. A chain takes them from a slot you name, and every block before it stays what it was ([docs/model-lane.md](../../docs/model-lane.md#bigger-models)).

```toml
[upgrades]
model_lane = true
bigger_models = true
bigger_models_from = 5000000   # a later slot than the chain's newest block
```

Without a slot it is the next block. [It can't be undone](#what-cant-be-undone), and following nodes need `--accept-upgrades` before that slot. Set it on staging first, then on the live chain with a slot of its own. A model announced for an earlier slot waits for this one. `neuron-node model announce` says so before it sends, and the node's log says so too.

## The chain's rules

Every transaction is checked when it is sent, whatever `skipPreflight` says, and again in its block. One that is refused changes nothing, pays nothing and leaves no record. One that runs and fails pays its fee.

| Rule | Limit |
|---|---|
| Transaction size | 64 KiB. In base58 1,683 characters, so use base64 for more |
| Account keys | 38, all different |
| Fee | 5,000 lamports for each signature, burned |
| Blockhash | One of the last 150 |
| Compute | 1.4 million units for a transaction, 48 million for a block. The rest wait for the next block |
| Transactions | 2,000 in a block, in the order they arrive. 50,000, or 64 MiB, can wait |
| Programs | Placed in the first block. A transaction with an instruction to deploy, upgrade or close one is refused |
| Version | Legacy. v0 is refused |

The runtime features are those of Agave 3.0.13, on Agave 4.4.2, so that every old block runs the same as it did. Newer ones stay off ([why](sequencer/src/features.rs)). Programs in sBPFv3 run.

**Check a blockhash yourself.** `getBlock` adds a `neuron` field with the roots it is made from:

```
sha256("neuron-block-v2" ‖ parent ‖ slot ‖ time ‖ stateRoot ‖ txRoot)
sha256("neuron-block-v3" ‖ parent ‖ slot ‖ time ‖ stateRoot ‖ txRoot ‖ laneRoot)     from the lane's first block on
```

`slot` and `time` are 8 bytes each, little-endian. `txRoot` is all zeros for an empty block.

**What the model calls save.** A program's own bytecode spends about 23 compute units on each multiply-add. The chain's `sol_infer_matmul_i8` does 8,192 of them for 1,988 units instead of 187,399. In `apps/chain`, `cargo test -p neuron-sequencer --test sol_infer -- --nocapture` prints the comparison. The calls and their limits are described in [`sequencer/src/infer.rs`](sequencer/src/infer.rs). They are Neuron Network's own, so Solana refuses a program that uses them.

### Differences from Solana's RPC

web3.js, spl-token, Anchor and the Solana command-line tool work as they are.

- Every slot is a block, empty ones too, so block height and slot are the same. Included transactions are `finalized` at once.
- Accounts asked for as `jsonParsed` or `base64+zstd` come back as base64. There are no memos, token balances or lookup tables, and no `accountSubscribe` or `programSubscribe`.
- A node with `tx_history_slots` forgets old transactions. `getFirstAvailableBlock` says where it starts, and an older block gets `-32001`.
- Account scans go through every account, so filter them. An answer over 16 MiB gets `-32012`: use `dataSlice`, or `signatures` and then `getTransaction`. A smaller block can get it too, for too much base58: ask for `base64`.
- Base58 account data stops at 128 bytes. A batch is at most 100 requests, and `getBlocks` covers at most 500,000 slots. A WebSocket connection has at most 100 subscriptions.
- Over the WebSocket, a notification (a method with no `id`, such as web3.js's heartbeat) gets no answer. Anything else that isn't a request gets `-32600`, as over HTTP.
- `getAccountProof` proves an account against a checkpointed block, for withdrawals over the bridge. An account that has changed since needs a later one (`getProofSnapshots` lists them). A node with `[settlement]` keeps the last 32 (`proof_snapshots`), at 64 bytes for each account in each.

### Big models

A new chain can be made with room for models of a billion parameters or more. One layer of such a model is bigger than any account Solana gives a program (10 MiB).

```toml
[upgrades]
big_models = true
```

A model's layer may then be up to 128 MiB, in a read-only account of its own. A transaction may ask for 3 million compute units and load 256 MiB of accounts. One that names an account over 10 MiB as writable is refused (`InvalidWritableAccount`).

A model added on [the lane](#the-model-lane) doesn't need this. It is for models in the first block, which programs can run step by step.

### Wide models

Qwen3's shape needs more: heads of their own size, and a vocabulary of over 65,535 words. A new chain takes such a model in its first block when both are set:

```toml
[upgrades]
big_models = true
wide_models = true
```

Without the lane, such a model is slow. On a laptop (Apple M4 Pro), Qwen3-4B took 40 transactions for each word it wrote and 36 for each word it read, and did about 2.7 words a second at the start of a text. A question of 1,827 words with 12 new ones took 66,216 transactions and 760 seconds.

## Build and test

`apps/chain` has its own Rust version (`rust-toolchain.toml`), which rustup picks when cargo runs in here. What to build first and which suites to run are in [CONTRIBUTING.md](../../CONTRIBUTING.md#before-pushing). An old build of a program fails tests that the code would pass, and without the small models some tests pass without testing anything.

`npm run chain:settlement-e2e` (on port 18899) and `npm run chain:bridge-e2e` need a local Solana validator. `npm run chain:smoke` runs the real JavaScript clients against a node.

`fixtures/spl_token.so` and `fixtures/spl_associated_token_account.so` were copied from Solana's main network with `solana program dump`. Their sha256 starts with `8190d3f7` and `6804554e`.

**Never change what an old block gives when it runs again.** A new rule starts at a slot. Every node that replays or follows the chain depends on that.

## Next

- Fraud proofs, to show on Solana that a single block is wrong.
- The bridge past 262,144 accounts on this chain, with a proof longer than one transaction, and getting back the rent of finished deposits.
- v0 transactions and lookup tables, parsed accounts, memos, token balances, and transactions older than a node holds in memory.
- An index for account scans.
- Deploying a program to a running chain, once it is decided who may and for what fee.
