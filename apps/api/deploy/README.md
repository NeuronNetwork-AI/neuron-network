# Running the API server

How to run the live server: the Railway service `terminal`, in the project `neuron-network`. The service and its `TERMINAL_*` settings keep that old name.

One container runs a Neuron Network node and `apps/api/server.ts`, which tells the story on it. Everything that has to last is on one volume, mounted at `/data`. The service has no public address: the `site` service passes requests on to it.

## Find your task

| I want to | Go to |
|---|---|
| Fix something that is broken | [When something is broken](#when-something-is-broken) |
| Set the service up | [Set up](#set-up) |
| Put a new version live | [Deploy](#deploy) |
| See if it runs well | [Check that it runs](#check-that-it-runs) |
| Save the chain, or readers' records | [Back up](#back-up) |
| Get lost data back | [Restore](#restore) |
| Undo a deploy | [Go back a version](#go-back-a-version) |
| Start the story or the chain again | [Start a new story or a new chain](#start-a-new-story-or-a-new-chain) |
| Turn a feature on or off | [Change a setting](#change-a-setting) |
| Choose who may use a model | [Models for NEURON holders](#models-for-neuron-holders) |
| Add a model | [Adding a model](#adding-a-model) |
| Let someone's machine in, or take it out | [Answers written on other machines](#answers-written-on-other-machines) |
| Report the chain to Solana | [Checkpoints on Solana](#checkpoints-on-solana) |
| Put the story on Solana | [The story on Solana](#the-story-on-solana) |

## What can't be undone

Read this before you deploy, go back a version or change a setting.

- **Another program or story model makes a new chain, and the server deletes the old one, its keys included.** That happens when the image's `neuron_llm_rollup.so` or the story's model (`NEURON_MODEL`) isn't the one the chain was made with. Going back a version across such a change does the same. Only a chain that reports to Solana is safe from it: the server then refuses to start.
- **`MODEL_LANE=1` and `POST_QUANTUM_KEYS=1` change a kept chain for good.** Removing the setting later doesn't take them off. Never set one to try it out: [staging](../../../deploy/README.md#staging) has a chain of its own for that.
- **After either change, an older version can't open the chain.** The only way back is a backup of the volume from before it.
- **`LANE_AUTHORITY`, `LANE_MAX_POSITIONS` and `LANE_FROM_SLOT` are read once,** when the chain takes the lane on. Without `LANE_AUTHORITY`, no model can ever be added.
- **`/data/chain/keys/story.pq.json` can't be replaced** on a chain with post-quantum keys. Without it the story can never write on that chain again.
- **A character's name stays.** One that gets past the word list is in the story, on the page and on the chain for good.

These keys never go on the server: the one that can upgrade the programs on Solana, and the one `LANE_AUTHORITY` names. The keys that do go there are settings on the service or files on its volume, never in the repo.

## Set up

1. Add the volume: `railway volume add --service terminal --mount-path /data`.
2. Set these on the service:

   | Setting | Why |
   |---|---|
   | `RAILWAY_DOCKERFILE_PATH=deploy/terminal/Dockerfile` | Where Railway finds the Dockerfile |
   | `PORT=8080` | Where the site looks for the server, on Railway's private network. `TERMINAL_FEED` on the `site` service names another address |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30` | A stop needs up to 25 seconds to save the chain. If it is cut short, the next start has up to 1,000 blocks to run again |

3. Give it 2 GB of memory for the story alone, which needs about 1.5 GB. Give it more with the lane or another model. The lane holds the story's model twice, and every model added to it stays in memory too: reading Qwen3-4B took up to about 4 GB on a laptop.
4. [Deploy](#deploy).

The image keeps the story and the chain on the volume (`TERMINAL_STATE`, `TERMINAL_WORK`). Anything kept elsewhere is gone at the next deploy.

The service is billed by use and keeps most of one processor core busy. The live chain writes about 13 GB of blocks a day before compression. The oldest are deleted past 20 GB (`ARCHIVE_MAX_BYTES`), so the volume needs more room than that.

## Deploy

Before:

1. Read [What can't be undone](#what-cant-be-undone).
2. Try the change on [staging](../../../deploy/README.md#staging). A push there deploys by itself, so set any new setting on the staging service first.
3. If the change touches how the chain or the story is kept, [back up the volume](#back-up). Going back a version doesn't bring the data back.
4. If it adds an address, `apps/site/deploy/Caddyfile` has to pass it on, so deploy the site too. Deploy this server first when a page would offer something it can't answer yet.

Then, from the repo root, with version 5 of Railway's command-line tool:

```bash
railway up --ci --service terminal
```

After: [check that it runs](#check-that-it-runs).

### What a deploy does to the site

Railway never runs two copies of a service with a volume. It builds the new version while the old one runs, stops the old one, then starts the new one. That gap was 27 seconds on 2026-12-22.

| Who | What they see |
|---|---|
| Pages and machines | The site holds a request for up to a minute and sends it on once the new copy listens. After that it answers `503`, and says to try again in 10 seconds. A page with a shorter limit of its own, such as the Terminal's 20 seconds, may say a message didn't go through |
| The live story | It pauses, says the characters are being updated, and goes on in a new chapter. After a clean stop no block is run again |
| Readers in a chat | Their conversation ends, and the page starts a new one with their next message |
| Readers signed in with a wallet | They stay signed in |
| Operators | Their machines wait and carry on. Their reports, links and requests to join are on the volume |

## Check that it runs

| Look at | It is well when |
|---|---|
| `https://neuronnetwork.dev/feed/health` | `status` is `ok`, and `turn` has gone up when you look again |
| `https://neuronnetwork.dev/rpc/info` | `genesis.blockhash` is the same as before the deploy. While the story goes to Solana, `pages.problem` is null |
| Railway's log | No line starts with `a new chain:`. If one does, the old chain is gone |
| `/data/chain/node.log` on the volume | The node's own words, which Railway's log doesn't have. With checkpoints on, it says `settlement: synced` |

## Back up

**The whole volume.** This is the only copy that can bring the chain and its keys back. In Railway, open the volume's Backups tab. Take one before:

- a deploy that changes how the chain or the story is kept, or that has another program or story model
- switching on the lane or post-quantum keys. Try restoring that backup once first
- deleting anything on the volume

**Readers' records, to your own computer.** The chain's old blocks are deleted and the saved story holds only its last 200 lines, so nothing else says who took part. Run these often. They only ever add to your copy:

```bash
node apps/api/scripts/story-backup.ts      # first: picks and profiles are checked against it
node apps/api/scripts/asks-backup.ts
node apps/api/scripts/picks-backup.ts
node apps/api/scripts/profiles-backup.ts
```

Each one reads the public site, writes to a folder in `~/.config/neuron/`, and checks every entry and signature. If something is wrong it names it and ends with code 1 ([how](../scripts/README.md)).

What is on the volume:

| In `/data` | What it is |
|---|---|
| `chain/` | The chain, with its keys in `payer.json`, `faucet.json` and `keys/`. The keys are of use only with their chain, so keep them together |
| `terminal-state.json` | Where the story is, and who waits in line |
| `story.jsonl`, `asks.jsonl`, `picks.jsonl`, `profiles.jsonl`, `operators.jsonl`, `pages.jsonl` | The records. They only grow. The scripts above copy the first four |
| `reader-sessions*.json` | The chats' accounts on the chain, used again after a restart |
| `wallets-seen.txt`, `holder-passes.json`, `holder-locks.json` | When each wallet first signed in, who is signed in, and who has qualified. A wallet that isn't in the first gets a new test day. It holds the newest 100,000 |

## Restore

1. If the site still answers, run the four backup scripts above. The volume loses what was written since its backup.
2. If the backup is from before the lane or post-quantum keys, unset their settings first. Otherwise the chain takes them on again.
3. Restore the backup in the volume's Backups tab. The chain, its keys, the story and the records all go back to that moment together.
4. [Check that it runs](#check-that-it-runs).

If only `story.pq.json` is missing, put that file back in `/data/chain/keys/` and start the server. It never makes a new one in its place.

## Go back a version

1. Read [What can't be undone](#what-cant-be-undone). If the older version has another program or story model, or can't open the chain, you need a backup from that time too.
2. In Railway, open the `terminal` service's Deployments, then the one to go back to, and choose Rollback. Deploying the earlier commit works too. The gap is the same as for any deploy.
3. [Check that it runs](#check-that-it-runs).

The volume isn't rolled back. The older version goes on with the chain, the story and the records as they are, and leaves files it doesn't know alone.

## Start a new story or a new chain

- **A new story on the same chain:** delete `/data/terminal-state.json`, then deploy. Everyone waiting in line is dropped too.
- **A new chain:** [back up the volume](#back-up) first. Then delete `/data/chain` as well, and deploy. The old chain and its keys are gone. If it reported to Solana, the new one has to be [registered under another chain id](#checkpoints-on-solana).

## Change a setting

Set the variable on the service and deploy. To switch a feature off, unset it and deploy. Its records stay on the volume. Only the lane and post-quantum keys can't be taken off a chain.

A switch is on only when it is `1`. Most settings that can't be used stop the server at the start, and the log names them. [Settings](../settings/README.md) has the exceptions and the other rules.

| Switch | What it opens |
|---|---|
| `VISITOR_ASKS` | [Questions from readers](#questions-from-readers) |
| `STORY_SO_FAR` | [The story so far](#the-story-so-far) |
| `READER_PICKS` | [Readers' picks](#readers-picks) |
| `READER_CHARACTERS` | [Readers' characters and profiles](#readers-characters-and-profiles) |
| `READER_TERMINAL` | [Readers' own terminals](#readers-own-terminals), with the wallet gate and lending |
| `OPERATORS` | [Operators](#operators) |
| `STORY_PAGES` | [The story on Solana](#the-story-on-solana). It pays fees |
| `POST_QUANTUM_KEYS` | [Post-quantum keys](#post-quantum-keys). For good |
| `MODEL_LANE` | [The model lane](#the-model-lane). For good |

These work without being set. A feature's own settings are in its part below.

| Setting | What it changes |
|---|---|
| `NEURON_MODEL` | The story's model. **Another one makes a new chain** |
| `TERMINAL_STATE`, `TERMINAL_WORK` | Where the story and the chain are kept. **In another place, a new one starts** |
| `TERMINAL_KEEP_CHAIN` | Carries the chain on after a restart, as `--keep-chain` does in the image's start command. **Without either, every start deletes the chain and makes a new one** |
| `ARCHIVE_MAX_BYTES` (20 GB) | How much of the chain's old blocks is kept. **A lower number deletes blocks** |
| `SNAPSHOT_EVERY_SLOTS` (1,000) | How often the chain is saved, so how many blocks a crash can leave to run again |
| `TERMINAL_STORY`, `TERMINAL_ASKS`, `TERMINAL_PICKS`, `TERMINAL_PROFILES`, `TERMINAL_OPERATORS`, `TERMINAL_PAGES`, `TERMINAL_READER_SESSIONS` | The place of one file, when it isn't beside `TERMINAL_STATE` |
| `TURN_PAUSE_MS` | The pause between turns. The image's start command says 2,500, and an option wins over a setting |
| `SEASON_TURNS` | On a chain that isn't kept, makes a new one after this many turns |
| `SITE_URL` | The site that shared links lead to |
| `FEED_HOST`, `FEED_ORIGINS` | The address the server listens on, and the other sites whose pages may call it |
| `NEURON_FONTS` | The folder with the typeface for shared pictures |
| `STORY_DEBUG` | Says more in the log. Any value turns it on, `0` too |

The explorer's `/rpc` needs no setting. It only looks things up, apart from the notice that [adds a model](#adding-a-model).

**Old paths.** A setting or a start command on the service may still name a file by its old place, such as `/app/apps/terminal/`, `/app/llm/` or `/app/rollup/`. The [Dockerfile](../../../deploy/terminal/Dockerfile) links each one to the new place. Remove those links only when nothing on the service names one.

**On your own machine.** Start the server with the option below and the site with `npm run site`, then open the page in a browser with a wallet.

| `node apps/api/server.ts` with | Page on `http://localhost:4173` |
|---|---|
| `--asks`, `--characters` or `--so-far` | `/story/` |
| `--picks` | `/picks/` |
| `--reader-terminal` | `/terminal/` |
| `--keep-chain --operators`, then `npm run chain:follow -- --from http://127.0.0.1:4174` | `/operators/` |

## The features, one by one

What a reader signs for a question, picks, a character or a sign-in costs nothing and moves no funds. Nothing is paid for taking part, and the site doesn't say otherwise.

### Questions from readers

`VISITOR_ASKS=1`. A reader signs a question with their wallet, and a character answers it on its next turn. The question and the answer go on the chain, and the wallet's address doesn't.

Every signed question is kept in `asks.jsonl`, which anyone can read at `/feed/ask`. When you switch this off, questions still in line aren't asked.

### The story so far

`STORY_SO_FAR=1`. A chapter starts with the narrator's last line of the one before. It costs no extra turn.

### The record of the story

It is on by itself. Every line since it was switched on is in `story.jsonl`, about 5 MB a day, and anyone can read it at `/feed/story`. Picks and the pages on Solana need it.

- To see what the model read for a turn: take `system` from the last `start` entry, then each turn from the last one marked `opens`, as its `question` and its `raw` answer, then the turn's own question.
- Each entry holds the fingerprint of the one before, so a changed or missing entry shows. It is still our server's account of what the chain computed.
- A turn's number can be there twice, when the server was stopped just after it wrote a line.

### Readers' picks

`READER_PICKS=1`. A reader marks ten lines of the story as good or not good and signs them, so a later model can learn from them. Nothing about a pick goes on the chain. The log is `picks.jsonl`, at `/feed/picks`.

### Readers' characters and profiles

`READER_CHARACTERS=1`. A reader's character visits the story, and their wallet gets a public profile. The character's name goes on the chain. The wallet's address and the display name don't, but the story's public record holds them. The log is `profiles.jsonl`, at `/feed/profiles`.

- The word list doesn't catch every bad name, and a name can't be taken back.
- Pictures for shared links need the Satoshi typeface, which isn't in the repo. The image fetches it. On your own machine, run `NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh`. The log says `pictures of readers' characters: ready`, or why not, and links then show the site's own card.
- When you switch this off, characters still in line are dropped.

### Readers' own terminals

`READER_TERMINAL=1`. A reader talks with a model in a conversation of their own. Every word is on the chain, as public as the story, and the page says so before the first message.

`TERMINAL_CHAT_MODELS` names the file that lists the models a reader can choose. The live list is in the image, at `/app/apps/api/deploy/chat-models.json`, and is used only once the setting names it. Without a file, the story's model is the only one. A model is offered when it is on the list and live on the chain. To add one, see [Adding a model](#adding-a-model).

### Models for NEURON holders

A model can be kept for wallets that hold NEURON. The [wallet gate](../wallet-gate/README.md) checks this on our server, because the chain can't see balances on Solana. The answers are still public, like every other.

**The rule,** unless the settings below change it. For its first 24 hours after signing in, a wallet needs 1 NEURON. After that it needs $50 worth, at the mean price of the last day. Once it qualifies, it keeps passing while it holds that number of tokens. Tokens in a pool or a lock don't count.

**Free or gated.** `gate-access.json` in this folder says it for each model, and for lending a graphics card (`lend`). A model it doesn't name is gated when its entry in the list of models has `"holders": true`. To change this without a deploy, set `GATE_ACCESS_FILE` once to a copy on the volume and edit that copy: the next message follows it. If the file is wrong at a start, the server doesn't start. If it goes wrong later, the last good one stands and the log says so.

**Two providers.** The gate watches balances through two Solana providers at once, from different companies, so one can fail. Set these before you deploy or push to `staging`:

| Setting | Value |
|---|---|
| `GATE_PROVIDERS` | Two names, such as `helius,solanatracker` |
| `HELIUS_API_KEY` | For `helius`, the same setting as the wallet check-up's |
| `GATE_SOLANATRACKER_RPC_URL`, `GATE_SOLANATRACKER_WS_URL` | The two addresses from its dashboard, with the key in them. Check the plan's limits on requests and open connections |
| `GATE_<NAME>_RPC_URL`, `GATE_<NAME>_WS_URL` | The same for any other provider |

Without two providers the free models still work and every gated model stays closed. The log says what is missing (`wallet gate (closed): …`).

| Setting | If unset |
|---|---|
| `GATE_TEST_DAY` | `on`. `off` skips the first day's easier rule |
| `GATE_TEST_DAY_HOURS`, `GATE_MIN_NEURON` | 24 hours, 1 NEURON |
| `GATE_MIN_USD` | 50 |
| `GATE_MIN_USD_FROM` | The minimum in dollars counts now. With a time, any amount is enough until then |
| `GATE_PRICE_MINUTES` | The price is read every 10 minutes |
| `HOLDERS_MINT`, `HOLDERS_PRICE_URL` | NEURON, and Jupiter's price |

The old names `HOLDERS_MIN_USD` and `HOLDERS_MIN_USD_FROM` count while the new ones aren't set. `HOLDERS_RPC_URL` alone still works without `GATE_PROVIDERS`: a wallet is then asked about when it signs in and while its pass is used, and isn't watched. The log says when an old name is in use.

**When a provider fails.** `/feed/health` shows each one under `holders.feed`. With one down, the other goes on. With both down, wallets that were passing keep passing and nobody new gets in. If the price can't be read, the last one stands for an hour.

### Operators

`OPERATORS=1`. Anyone can run a copy of the chain, which runs every block again and sends us signed reports ([how](../../chain/README.md#following-a-chain)). It needs a kept chain. The page is `https://neuronnetwork.dev/operators/`, and the log is `operators.jsonl`, at `/feed/operators`.

- A report doesn't prove that the blocks were run again, and a report that a block differs can be made up. The page says so. No report stops or changes a block.
- When two listed operators say the same block differs, the rows show a disagreement. Look into it: nobody is marked for it.
- Each operator costs us data: about 480 MB to start, then perhaps 1.5 GB a day. The daily number is worked out from a local trial, not measured.
- Switched off, `/sync` answers 404. Operators' nodes wait and try again, and machines that write answers can't fetch the chain's files.
- `TERMINAL_OPERATORS_ODD_AFTER` (3) is how many times a listed operator may stand alone about a block before it leaves the list. `TERMINAL_OPERATORS_MAX_MB` (1,024) is where the log stops taking reports.

### Post-quantum keys

`POST_QUANTUM_KEYS=1`. The story and its voices then sign with two keys each, and the chain checks both. **It can't be undone.**

1. Rehearse it: `node packages/model/scripts/story-check.ts --pq-upgrade --turns 3`.
2. [Back up the volume](#back-up), and try restoring it once.
3. Set the variable, deploy, and watch `/data/chain/node.log`. If the new version can't run the chain's blocks again, it stops before it changes anything, and the old version still works. Once the log says `post-quantum keys start with the next block, slot N`, there is no way back.
4. Railway's log then says `post-quantum keys: the story key and 4 voices sign with Ed25519 and ML-DSA-44`.
5. Back up the volume again. It now has new keys in `/data/chain/keys`.

The chain stays the one registered on Solana.

| File in `/data/chain/keys` | If it is lost |
|---|---|
| `story.pq.json` | The server doesn't start, and names the file. Put it back. If it is gone for good, so is the chain |
| `voice-<id>.json`, `voice-<id>.pq.json` | The voice gets a new pair by itself. The old files are kept as `*.lost-<time>` |
| `steps.json` | It owns nothing. It pays for the model's steps |

### The model lane

The live chain has the lane since block 4,047,724 (2026-12-18), with `MODEL_LANE=1`, `LANE_AUTHORITY` and `LANE_MAX_POSITIONS=32768`. For the test network, the node stays on the service's own processor and reads every machine's answer again ([decisions 3 and 4](../../../docs/model-lane.md#decisions-for-you)).

If `MODEL_LANE` is unset later, the story goes back to its old way of writing, on the same chain. The lane stays on the chain.

To have another chain take it on, **which can't be undone**:

1. [Back up the volume](#back-up), and try restoring it once.
2. Set `LANE_AUTHORITY` to the address of the key that will add models. Keep the key itself off the service.
3. Set `LANE_MAX_POSITIONS`: how many words, read plus written, one block's answers may hold. No model with a longer context can ever be added, so use the longest a later model should have, such as 32768. Unset it is 4,096. A higher number also lets a block hold more work, which every operator runs again.
4. Set `LANE_FROM_SLOT` to a block far enough ahead for operators to get ready. `getSlot` on `/rpc` gives the block now, and a day is about 216,000 blocks. Unset, it is the next block. The story waits for that block.
5. Tell operators on the Operators page that they need a `neuron-node` from 2026-12-17 or later, started with `--accept-upgrades`. Any other stops at that block.
6. Make sure there is memory for the story's model twice.
7. Set `MODEL_LANE=1` and deploy. The story starts a new chapter.

Railway's log then says `model lane: since block …` with the chain's rules at every start. It also says when `LANE_AUTHORITY` or `LANE_MAX_POSITIONS` does nothing, because the chain has other rules already. `LANE_GPU=1` writes the answers on a graphics card, with a node built for it.

### Adding a model

Do this from the computer that holds the key `LANE_AUTHORITY` names, with a `neuron-node` built there. **The key never goes on the service.**

1. Check that the volume has room for the file and 2 GiB more, and the service has memory for the model.
2. Announce it, then send the file. Choose a slot `S` that leaves operators time to download it:

   ```bash
   neuron-node model announce model.nllm --from-slot S --authority key.json --rpc https://neuronnetwork.dev/rpc
   neuron-node model upload model.nllm --authority key.json --to https://neuronnetwork.dev
   ```

   If the upload is cut off, run it again: it goes on from there.
3. To offer it to readers, put its tokenizer and config in the image if they aren't there (the [Dockerfile](../../../deploy/terminal/Dockerfile) fetches Qwen3-4B's).
4. Add an entry to the file `TERMINAL_CHAT_MODELS` names, and deploy:

   ```json
   { "id": "smollm2", "model": "smollm2-360m-instruct", "name": "SmolLM2 360M", "line": "Small and quick.", "address": "<model address>", "holders": true }
   ```

   `model` is its name in `fetch.sh`. `address` is its address on the chain, left out for the story's own model. `holders` keeps it for NEURON holders, unless `gate-access.json` says otherwise. An optional `system` replaces the system message.
5. The log says `<id> (<address>) is open on readers' terminals`, or why not yet. It tries again every five minutes. The tokenizer has to be that model's own.

A live model can't be changed or removed ([the chain's rules](../../chain/README.md#adding-a-model)). The key pays small fees on our chain. The story gives it 1 SOL of that chain at a start when it holds under 0.1.

### Answers written on other machines

Other people's machines can write answers on the lane. The node reads each answer again before a block holds it, so a wrong one never gets in ([how it works](../../chain/README.md#answers-written-on-other-machines)). It needs the lane and `OPERATORS=1`.

**Set it up.** Set `LANE_INVITE_KEY` to the address of a key made only for this. That key can't take work itself. `LANE_OPERATORS` can hold the first machines' addresses. It is read only until the node has a list of its own.

**Let a machine in, or take it out.** Its owner starts it with `neuron-node write --for https://neuronnetwork.dev --data-dir D`, which prints its address and asks to join. From your own computer, with no restart:

```bash
neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --requests
neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --add ADDRESS
neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --remove ADDRESS
```

`--requests` lists who is waiting, oldest first. A request proves nothing about the machine. A machine that is taken out gets no more work, and what it held goes back in the queue. After three wrong answers a machine gets no more work by itself.

**Machines linked to a wallet.** These are let in and paused by the [wallet gate](#models-for-neuron-holders), so the gate and `READER_TERMINAL=1` have to be on. Make a key only for this. Give it as the file `LANE_GATE_KEY_FILE`, or as its JSON in `LANE_GATE_KEY` where there is no place for a file, never both. It takes no work and changes no list. Every `LANE_GATE_SECONDS` (30, from 1 to 120) the server tells the node which wallets pass. **While nobody tells the node, it gives every linked machine no work.**

**Who writes what.** The story stays on our own node. Readers' chats go first to a machine that has their model, and our node writes one after 2 seconds if none took it. With `LANE_WRITE_HERE=0` our node writes nothing, so the story stops whenever no machine is running.

**Stop it.** Unset `LANE_OPERATORS`, `LANE_INVITE_KEY`, `LANE_GATE_KEY`, `LANE_GATE_KEY_FILE` and `LANE_WRITE_HERE` together, then deploy. Unsetting `LANE_OPERATORS` alone isn't enough while `LANE_INVITE_KEY` is set, because the node goes on with its own list. If a gate key or `LANE_WRITE_HERE=0` is left without the first two, the server doesn't start. After this our node writes every answer itself.

The node's files for this are `lane-*.json` in `/data/chain/data`.

### The story on Solana

`STORY_PAGES=1`. About once an hour the server posts the story's new lines to Solana, through the [neuron_record](../../../programs/neuron_record/README.md) program. A reader's own question and wallet address aren't in them. It is on since 2026-12-12, on devnet.

It costs about 0.004 SOL a day in fees. If a page can't be sent, the story goes on and the page is tried again. `pages.problem` in `/rpc/info` says why.

To switch it on:

1. The program has to be on that network. Make a key only for posting, and start the record once, from your own computer, with the key that can upgrade the program. **That key stays off the server.**

   ```bash
   solana-keygen new --no-bip39-passphrase -o ~/.config/neuron/story-recorder.json
   node apps/api/scripts/pages-post.ts init --rpc <Solana RPC URL> --admin <the upgrade authority's keypair> \
     --recorder $(solana-keygen pubkey ~/.config/neuron/story-recorder.json)
   ```

2. Give the new key some SOL. 1 SOL lasts more than 200 days.
3. Set `STORY_PAGES=1`, `PAGES_RPC_URL` and `PAGES_KEY` (the JSON in the new key's file), and deploy. The first start posts everything the record holds, oldest first.

Solana's public address limits requests, so a page takes minutes there. A provider's address doesn't, and only its host is ever logged. Optional: `PAGES_KEYPAIR` (a file in place of `PAGES_KEY`), `PAGES_ID` (the story's number, 1), `PAGES_PROGRAM` (the program's address), `PAGES_PRIORITY` (a priority fee, in micro-lamports per compute unit).

To check the pages from outside, run `node apps/api/scripts/pages-check.ts --rpc <Solana RPC URL>` ([what it proves](../../../programs/neuron_record/README.md#what-it-proves-and-what-it-doesnt)). To stop, unset `STORY_PAGES` and deploy. What is on Solana stays.

### Checkpoints on Solana

The node can post the chain's state to the `neuron_settlement` program about once a minute, for about 5,000 lamports each time. A checkpoint is our claim: nobody can challenge one yet.

| Setting | What it is |
|---|---|
| `SETTLEMENT_RPC_URL` | Solana's address, such as `https://api.devnet.solana.com`. It switches checkpoints on. A key in it is never written to the volume |
| `SETTLEMENT_SEQUENCER_KEY` | The key that signs and pays, as JSON. It needs a little SOL. It is kept off the volume. `SETTLEMENT_SEQUENCER_KEYPAIR` names a file instead |
| `SETTLEMENT_CHAIN_ID` (1) | The number the chain is registered under. **With another number, change `--chain-id` in `apps/site/operators/index.html` too,** or operators' nodes stop |
| `SETTLEMENT_EVERY_BLOCKS` (150) | How often it posts |

**Register a chain.** This is done once for each chain, from your own computer, with the settlement program's admin key (the one that can upgrade it). **That key never goes on the server.** Until then the node logs `not initialized` and waits.

1. Take `genesis.blockhash` and `genesis.stateRoot` from `https://neuronnetwork.dev/rpc/info`.
2. Write `settle.toml`:

   ```toml
   data_dir = "unused"

   [settlement]
   solana_rpc_url = "https://api.devnet.solana.com"
   chain_id = 1
   sequencer_keypair = "/path/to/terminal-sequencer.json"
   ```

3. Run:

   ```bash
   apps/chain/target/release/neuron-node init-settlement --config settle.toml \
     --admin ~/.config/neuron/devnet-deployer.json \
     --genesis-blockhash <genesis.blockhash> --genesis-state-root <genesis.stateRoot>
   ```

4. The node logs `settlement: synced`, then each checkpoint.

### The language model's program

Railway can't build `neuron_llm_rollup.so`, so it is in this folder. Its sha256 is `28cab0b04e4d871aaab98bf585a9434a673c42cf34cd503843c31fbf9167f59e`.

It is older than its source on purpose: **replacing it makes a new chain.** It is for this service only. The tests need a new build, and fail with this one. To replace it anyway:

```bash
npm run model:build-programs
cp apps/chain/target/deploy/neuron_llm_rollup.so apps/api/deploy/
shasum -a 256 apps/api/deploy/neuron_llm_rollup.so   # put it in the line above
```

## When something is broken

Look at Railway's log for the service, then at `/data/chain/node.log`. If a deploy caused it, [go back a version](#go-back-a-version) first and look for the cause after. Don't delete anything on the volume to get it running.

| What you see | What to do |
|---|---|
| `the chain in … can't carry on: …` and the server stops | The image has another program or story model, and the chain reports to Solana. Nothing is deleted. Go back to the version before. Don't unset `SETTLEMENT_RPC_URL` to get past it: that deletes the chain |
| `a new chain: …` | The program or the model changed, the start command lost `--keep-chain`, or there was no chain. The old chain is deleted. [Restore](#restore) the volume and go back a version |
| `… is genesis version …, this neuron-node uses …`, or an older version can't open the chain | The chain took on the lane or post-quantum keys. Deploy the newer version again, or [restore](#restore) a backup from before it |
| `post-quantum keys: the story key … has a post-quantum key registered` | `story.pq.json` is missing or is another key's. Put the right one back in `/data/chain/keys` |
| A message that names a setting | Correct that setting. After a machine setting was unset, see "Stop it" under [Answers written on other machines](#answers-written-on-other-machines) |
| `turn … failed (…/5)` | The node starts again and the chapter starts over. After five in a row the server stops, and Railway starts it again. The cause is in `node.log` |
| `the node didn't stop in time` | The next start runs up to 1,000 blocks again. Check `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30` |
| The site answers `503` with `"error":"down"` | The server doesn't listen yet, or has stopped. During a deploy, wait a minute |
| `wallet gate (closed): …` | A provider's setting is missing. See [Models for NEURON holders](#models-for-neuron-holders) |
| A gated model turns everyone new away | Look at `holders.feed` in `/feed/health`: both providers may be down |
| Linked machines get no work | The gate isn't telling the node who passes. Check the gate key, `READER_TERMINAL` and the providers |
| `pages.problem` in `/rpc/info` | It says why a page can't be sent. The key may be out of SOL |
| `settlement: … is not initialized` in `node.log` | [Register the chain](#checkpoints-on-solana) |
| Two operators say the same block differs | It may be real. Compare their reports in `/feed/operators` with our block |
