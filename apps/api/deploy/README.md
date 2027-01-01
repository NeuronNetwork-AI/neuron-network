# Running the API server

This server runs Neuron Network's live test network: the chain's node, the live story, readers' chats with the models, the feeds behind the Operators page and the checkpoints on Solana. This guide is how to run it: the Railway service `terminal`, in the project `neuron-network`. The service and its `TERMINAL_*` settings keep that old name.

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
| Read, delete or put back a file on the volume | [Open the files on the volume](#open-the-files-on-the-volume) |
| Start the story or the chain again | [Start a new story or a new chain](#start-a-new-story-or-a-new-chain) |
| Turn a feature on or off | [Change a setting](#change-a-setting) |
| Choose who may use a model | [Models for NEURON holders](#models-for-neuron-holders) |
| Add a model | [Adding a model](#adding-a-model) |
| Let someone's machine in, or take it out | [Answers written on other machines](#answers-written-on-other-machines) |
| Report the chain to Solana | [Checkpoints on Solana](#checkpoints-on-solana) |
| Put the story on Solana | [The story on Solana](#the-story-on-solana) |

## What can't be undone

Read this before you deploy, go back a version or change a setting.

- **Another program or story model makes a new chain, and the server deletes the old one, its keys included.** That happens when the image's `neuron_llm_rollup.so` or the story's model (`NEURON_MODEL`) differs from the one the chain was made with, or when the service's start command has lost `--keep-chain`. Going back a version across such a change does the same. A chain that reports to Solana is safe from it: the server then refuses to start. It also refuses when that chain's files are missing, as on an empty volume.
- **`MODEL_LANE=1`, `POST_QUANTUM_KEYS=1` and `LANE_BIGGER_MODELS=1` change a kept chain for good.** Removing the setting later doesn't take them off. Never set one to try it out: [staging](../../../deploy/README.md#staging) has a chain of its own for that.
- **After any of these changes, an older version can't open the chain.** The way back is a backup of the volume from before it.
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

3. Give it 2 GB of memory for the story alone, which needs about 1.5 GB. Give it more with the lane or another model. The lane holds the story's model twice. A model added later takes memory only while this node runs it: reading Qwen3-4B took up to about 4 GB on a laptop. `LANE_MODELS` lists the added models this node runs, by address with commas between them, or `none`. Unset, it runs every one. Any other model is left to operators' machines, so the server needs neither its memory nor its file, only its outline (32 bytes for each 10 MiB). The story's model always runs here.
4. [Deploy](#deploy).

The image keeps the story and the chain on the volume (`TERMINAL_STATE`, `TERMINAL_WORK`). Anything kept elsewhere is gone at the next deploy.

The service is billed by use and keeps most of one processor core busy. The live chain writes about 13 GB of blocks a day before compression. The oldest are deleted past 20 GB (`ARCHIVE_MAX_BYTES`).

**Give the volume more than 50 GB.** Railway refuses a manual backup of more than half the volume's size. The blocks take 20 GB, Qwen3-4B takes 4 GB, and the records keep growing. A volume can be made bigger later, but never smaller.

## Deploy

Before:

1. Read [What can't be undone](#what-cant-be-undone).
2. Try the change on [staging](../../../deploy/README.md#staging). A push there deploys by itself, so set any new setting on the staging service first.
3. If the change touches how the chain or the story is kept, [back up the volume](#back-up). Going back a version doesn't bring the data back.
4. If it adds an address, `apps/site/deploy/Caddyfile` has to pass it on, so deploy the site too. Deploy this server first when a page would offer something that needs the new server.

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

**The whole volume.** This backup is the one copy that can bring the chain and its keys back. In Railway, open the `terminal` service's Backups tab. Take one before:

- a deploy that changes how the chain or the story is kept, or that has another program or story model
- switching on the lane or post-quantum keys. Try restoring that backup once first
- deleting anything on the volume

Railway keeps at most 10 manual backups and then refuses a new one, and it refuses one of more than half the volume's size ([its limits](https://docs.railway.com/volumes/backups)). **Wiping the volume deletes its backups too.**

**Readers' records, to your own computer.** The chain's old blocks are deleted and the saved story holds its last 200 lines, so nothing else says who took part. Run these often. They add to your copy and never remove from it:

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
| `chain/` | The chain, with its keys in `payer.json`, `faucet.json` and `keys/`. Each key belongs to its chain, so keep them together |
| `terminal-state.json` | Where the story is, and who waits in line |
| `story.jsonl`, `asks.jsonl`, `picks.jsonl`, `profiles.jsonl`, `pages.jsonl` | The records. They grow and never shrink. The scripts above copy the first four |
| `operators-by-day.jsonl`, `operators-today.jsonl` | Operators' reports of the last 30 days, which are public, and today's, which aren't yet. An `operators.jsonl` is the older log with times in it. It is never sent, and the server deletes it once its last report is over 30 days old |
| `operators-day-ends.json` | The last block of each of the last 31 days, which operators' reports are compared with. Without it reports of the day are turned down until the next one begins |
| `reader-sessions*.json` | The chats' accounts on the chain, used again after a restart |
| `lender-verdicts.json` | Which linked wallets passed the gate at the last read of their balance, and when that was. Without it linked machines wait until each balance is read again |
| `machine-passes.json` | Who is signed in to see the machines they lend, by the hash of each pass. Without it they sign in again |
| `wallets-seen.txt`, `holder-passes.json`, `holder-locks.json` | When each wallet first signed in, who is signed in, and who has qualified. A wallet new to the first gets a new test day. It holds the newest 100,000 |

## Restore

**Rehearse it on [staging](../../../deploy/README.md#staging) first,** with a backup of staging's own volume. These steps follow the code and [Railway's page](https://docs.railway.com/volumes/backups).

**The order matters.** A restore ends with a deploy. If the version that deleted the chain is the one in place, it starts on the restored volume and deletes the chain again.

1. If the site answers, run the four backup scripts above. The volume loses what was written since its backup.
2. [Back up the volume](#back-up) as it is now, always. Step 4 can delete the chain that is on it, and while the site is down this is the one copy of what readers wrote since the last backup. If Railway refuses the backup, don't go on: make the volume bigger, or delete the oldest manual backup that you don't need.
3. **Check the service's start command.** It has to be empty, which means the image's own, or have `--keep-chain` in it.
4. **Put back a version that can run the backup's chain:** one with the program and the story model that chain was made with. Use its settings from that time too. If the backup is from before the lane or post-quantum keys, unset `MODEL_LANE` or `POST_QUANTUM_KEYS`, or the chain takes them on again. Check out that version's commit and deploy it with `railway up`, so that it is the newest deploy: Railway's docs don't say which version a restore starts after a Rollback. It may fail to start on the volume as it is now. That is fine.
5. In the Backups tab, choose Restore on the backup. Railway mounts it as a new volume and keeps the old one, unmounted. Don't delete the old one. Look at Details: nothing but the volume should change. Then choose Deploy. The chain, its keys, the story and the records all go back to that moment together.
6. [Check that it runs](#check-that-it-runs).

Don't use "Restore into new service" for this service. The copy would run with the same keys beside the live one.

**After a restore,** three things no longer fit the older volume:

- **The copies on your own computer.** They are longer than the server's records now. The next runs miss entries and then damage the copy. Before you run a script again, move the four copies to another folder and keep them: they are the one record of what was lost. The scripts then start new copies in the usual place.
- **Checkpoints on Solana,** if any were posted since the backup. The node waits until the chain is past the last one, then logs `this data dir diverged from the settled chain; not posting`. The settlement program's admin has to take Solana back to a checkpoint that the restored chain has, with `rewind` or `rewind_to`, the program's own instructions ([how](../../../programs/neuron_settlement/README.md)).
- **The story on Solana,** if any page was posted since the backup. No more pages are posted, and `pages.problem` in `/rpc/info` says that the file `holds fewer than` the entries Solana has, or `doesn't follow what Solana has`. A page on Solana can't be taken back.

If `story.pq.json` alone is gone, [put that file back](#open-the-files-on-the-volume) in `/data/chain/keys/`. The server never makes a new one in its place.

## Go back a version

1. Read [What can't be undone](#what-cant-be-undone). Compare the older version with the chain on the volume, not with the version that runs now. If the chain was made with another program or story model than the older version has, or that version can't open it, **stop here and follow [Restore](#restore)** with a backup from that version's time. A Rollback alone would delete the chain, or not start. If the server stopped with `can't carry on`, the chain is intact: go back to the version that made it, and don't restore.
2. **Before you go back, check what that deploy ran with,** because a Rollback brings back its settings too. Its start command has to be empty or have `--keep-chain`, and `NEURON_MODEL`, `TERMINAL_WORK`, `TERMINAL_KEEP_CHAIN` and `SETTLEMENT_RPC_URL` have to be the same as today. A wrong one can delete the chain at the first start. If you can't see them or one differs, don't use Rollback: deploy the earlier commit with `railway up`, which keeps today's settings, and check today's start command first. If `NEURON_MODEL` was changed by mistake, set it back to the model the chain was made with.
3. In Railway, open the `terminal` service's Deployments, then the menu of the one to go back to, and choose Rollback. Railway doesn't offer it for old deploys: deploy the earlier commit then too. The gap is the same as for any deploy.
4. [Check that it runs](#check-that-it-runs).

The volume stays as it is. The older version goes on with the chain, the story and the records as they are, and leaves files it doesn't know alone.

## Open the files on the volume

These commands act on the environment that `railway status` names. Look at that first.

**To read a file,** use Railway's tool. It asks which volume. `/` there should be the service's `/data`, and the first command shows if it is:

```bash
railway volume files list /
railway volume files download /chain/node.log ./node.log
```

**To delete or put back a file, the server must not be running.** It writes its files again after every turn and when it stops. This way also works when the server won't start. **Rehearse it on staging first:** these steps follow Railway's docs.

1. Write down the service's start command, and its healthcheck path if it has one.
2. Set the start command to `sleep infinity`, empty the healthcheck path, and deploy. The volume is then there and nothing writes to it. The site answers `503` meanwhile.
3. Open a shell with `railway ssh --service terminal`, and change the files in `/data`. To put a file there from your computer, use `railway volume files upload ./story.pq.json /chain/keys/story.pq.json`, with `--overwrite` if a wrong file is there.
4. Put the start command back exactly as it was, empty if it was empty, and the healthcheck path too. **Without `--keep-chain` the server deletes the chain.** Before you choose Deploy, check that it deploys the right version. After a Rollback, Railway's docs don't say which one it takes, so use `railway up` from the right commit.

Railway's docs don't say if `railway volume files` works while no container of the service runs.

## Start a new story or a new chain

Rehearse both on staging first. Deleting a file while the server runs has no effect, because it writes the story's file again.

**A new story on the same chain:** delete `/data/terminal-state.json` as [Open the files on the volume](#open-the-files-on-the-volume) says. Everyone waiting in line is dropped too. Turn numbers start again at 1, so once a character speaks on a number used before, `profiles-backup.ts` reports `is another line in an earlier entry` and ends with code 1 from then on. A new chain does the same.

**A new chain.** The old chain and its keys are gone for good, and with them the models added to it and the list of operators' machines and their links.

1. [Back up the volume](#back-up). Never wipe the volume instead: that deletes its backups.
2. Unset `LANE_FROM_SLOT` and `LANE_BIGGER_MODELS_FROM`. The node refuses to make a new chain with either.
3. If the chain reports to Solana, unset `SETTLEMENT_RPC_URL`. The server never makes or deletes a chain while it is set.
4. Delete `/data/chain` and `/data/terminal-state.json` as [Open the files on the volume](#open-the-files-on-the-volume) says.
5. Once the new chain runs, [register it](#checkpoints-on-solana) under a number that nobody has registered. Set `SETTLEMENT_CHAIN_ID` to that number, change it on the Operators page too, and set `SETTLEMENT_RPC_URL` again. From then on the server refuses to replace this chain.

## Change a setting

Set the variable on the service and deploy. To switch a feature off, unset it and deploy. Its records stay on the volume. The lane and post-quantum keys are the two that can't be taken off a chain.

A switch is on when it is `1`, and off for any other value. Most settings that can't be used stop the server at the start, and the log names them. [Settings](../settings/README.md) has the exceptions and the other rules.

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
| `TERMINAL_STORY`, `TERMINAL_ASKS`, `TERMINAL_PICKS`, `TERMINAL_PROFILES`, `TERMINAL_OPERATORS`, `TERMINAL_PAGES`, `TERMINAL_READER_SESSIONS` | The place of one file, when it is somewhere other than beside `TERMINAL_STATE` |
| `TURN_PAUSE_MS` | The pause between turns. The image's start command says 2,500, and an option wins over a setting |
| `SEASON_TURNS` | On a chain without `--keep-chain`, makes a new one after this many turns |
| `SITE_URL` | The site that shared links lead to, and the only one whose words a wallet can sign in or link a machine with. It has to be the address readers see |
| `FEED_HOST`, `FEED_ORIGINS` | The address the server listens on, and the other sites whose pages may call it |
| `NEURON_FONTS` | The folder with the typeface for shared pictures |
| `STORY_DEBUG` | Says more in the log. Any value turns it on, `0` too |

The explorer's `/rpc` needs no setting. It looks things up and changes nothing, apart from the notice that [adds a model](#adding-a-model).

**Old paths.** A setting or a start command on the service may name a file by its old place, such as `/app/apps/terminal/`, `/app/llm/` or `/app/rollup/`. The [Dockerfile](../../../deploy/terminal/Dockerfile) links each one to the new place. Remove those links once nothing on the service names one.

**On your own machine.** Start the server with the option below and the site with `npm run site`, then open the page in a browser with a wallet.

| `node apps/api/server.ts` with | Page on `http://localhost:4173` |
|---|---|
| `--asks`, `--characters` or `--so-far` | `/story/` |
| `--picks`, with `TERMINAL_STATE` set to a file, such as `TERMINAL_STATE=/tmp/story/state.json` | `/picks/` |
| `--reader-terminal` | `/terminal/` |
| `--keep-chain --operators`, then `npm run chain:follow -- --from http://127.0.0.1:4174` | `/operators/` |

## The features, one by one

What a reader signs for a question, picks, a character or a sign-in costs nothing and moves no funds. Nothing is paid for taking part, and the site doesn't say otherwise.

### Questions from readers

`VISITOR_ASKS=1`. A reader signs a question with their wallet, and a character answers it on its next turn. The question and the answer go on the chain, and the wallet's address doesn't.

Every signed question is kept in `asks.jsonl`, which anyone can read at `/feed/ask`. When you switch this off, questions waiting in line go unasked.

### The story so far

`STORY_SO_FAR=1`. A chapter starts with the narrator's last line of the one before. It costs no extra turn.

### The record of the story

It is on by itself. Every line since it was switched on is in `story.jsonl`, about 5 MB a day, and anyone can read it at `/feed/story`. Picks and the pages on Solana need it.

- To see what the model read for a turn: take `system` from the last `start` entry, then each turn from the last one marked `opens`, as its `question` and its `raw` answer, then the turn's own question.
- Each entry holds the fingerprint of the one before, so a changed or dropped entry shows. It is the server's account of what the chain computed.
- A turn's number can be there twice, when the server was stopped right after it wrote a line.

### Readers' picks

`READER_PICKS=1`. A reader marks ten lines of the story as good or not good and signs them, so a later model can learn from them. Nothing about a pick goes on the chain. The log is `picks.jsonl`, at `/feed/picks`.

### Readers' characters and profiles

`READER_CHARACTERS=1`. A reader's character visits the story, and their wallet gets a public profile. The character's name goes on the chain. The wallet's address and the display name don't, but the story's public record holds them. The log is `profiles.jsonl`, at `/feed/profiles`.

- The word list doesn't catch every bad name, and a name can't be taken back.
- Pictures for shared links need the Satoshi typeface, which the repo leaves out. The image fetches it. On your own machine, run `NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh`. The log says `pictures of readers' characters: ready`, or why not, and links then show the site's own card.
- When you switch this off, characters waiting in line are dropped.

### Readers' own terminals

`READER_TERMINAL=1`. A reader talks with a model in a conversation of their own. Every word is on the chain, as public as the story, and the page says so before the first message.

`TERMINAL_CHAT_MODELS` names the file that lists the models a reader can choose. The live list is in the image, at `/app/apps/api/deploy/chat-models.json`, and is used once the setting names it. Staging's is beside it, `chat-models-staging.json`: the live list and Qwen3-8B, 14B and 32B, which use Qwen3-8B's tokenizer. Without a file, readers get the story's model. A model is offered when it is on the list and live on the chain. The Models page lists every model live on the chain, and takes only its name and line from this file: one that isn't in it shows under a name made from its address, without a way to try it in the Terminal. To add one, see [Adding a model](#adding-a-model).

Who may use a gated model, the rule and its settings are in the next part, [Models for NEURON holders](#models-for-neuron-holders).

### Models for NEURON holders

A model can be kept for wallets that hold NEURON. The [wallet gate](../wallet-gate/README.md) checks this on the API server, because the chain doesn't read balances on Solana. The answers are public, like every other.

**The rule,** unless the settings below change it. For its first 24 hours after signing in, a wallet needs 1 NEURON. After that it needs $50 worth, at the mean price of the last day. Once it qualifies, it keeps passing while it holds that number of tokens. Tokens in a pool or a lock don't count. A wallet can pass its tokens on, and both wallets then hold a pass for a few seconds.

**Free or gated.** `gate-access.json` in this folder says it for each model, and for lending a graphics card (`lend`). A model it doesn't name is gated when its entry in the list of models has `"holders": true`. To change this without a deploy, set `GATE_ACCESS_FILE` once to a copy on the volume and edit that copy: the next message follows it. If the file is wrong at a start, the server doesn't start. If it goes wrong later, the last good one stands and the log says so.

**Two providers.** The gate watches balances through two Solana providers at once, from different companies, so one can fail. Set these before you deploy or push to `staging`:

| Setting | Value |
|---|---|
| `GATE_PROVIDERS` | Two names, such as `helius,solanatracker` |
| `HELIUS_API_KEY` | For `helius`, the same setting as the wallet check-up's |
| `GATE_SOLANATRACKER_RPC_URL`, `GATE_SOLANATRACKER_WS_URL` | The two addresses from its dashboard, with the key in them. Check the plan's limits on requests and open connections |
| `GATE_<NAME>_RPC_URL`, `GATE_<NAME>_WS_URL` | The same for any other provider |

Without two providers the free models work and every gated model stays closed. The log names what it needs (`wallet gate (closed): …`).

| Setting | If unset |
|---|---|
| `GATE_TEST_DAY` | `on`. `off` skips the first day's easier rule |
| `GATE_TEST_DAY_HOURS`, `GATE_MIN_NEURON` | 24 hours, 1 NEURON |
| `GATE_MIN_USD` | 50 |
| `GATE_MIN_USD_FROM` | The minimum in dollars counts now. With a time, any amount is enough until then |
| `GATE_PRICE_MINUTES` | The price is read every 10 minutes |
| `HOLDERS_MINT`, `HOLDERS_PRICE_URL` | NEURON, and Jupiter's price |

The old names `HOLDERS_MIN_USD` and `HOLDERS_MIN_USD_FROM` count while the new ones are unset. `HOLDERS_RPC_URL` alone works without `GATE_PROVIDERS`: a wallet is then asked about when it signs in and while its pass is used, with no watching in between. The log says when an old name is in use.

**When a provider fails.** `/feed/health` shows each one under `holders.feed`. With one down, the other goes on. With both down, a wallet that is being watched keeps passing for as long as it lasts, any other wallet keeps its last answer for about an hour, and nobody new gets in. If the price can't be read, the last one stands for an hour.

### Operators

`OPERATORS=1`. Anyone can run a copy of the chain, which runs every block again and sends signed reports to the site ([how](../../chain/README.md#following-a-chain)). It needs a kept chain. The page is `https://neuronnetwork.dev/operators/`, and the log of the last 30 days is at `/feed/operators`.

- Each machine reports once a day, and a day's reports are public once it is over, in UTC ([why](../../../docs/checking-answers.md#what-a-report-shows-of-its-operators-day)). Update this server before publishing a new `neuron-node`: a server from before this change refuses the new reports.
- Never publish `operators-today.jsonl` or `operators.jsonl`. They show when people's computers were on.
- A report doesn't prove that the blocks were run again, and a report that a block differs can be made up. The page says so. No report stops or changes a block.
- When two listed operators say the same block differs, the rows show a disagreement. Look into it: nobody is marked for it.
- Each operator costs the service data: about 480 MB to start, then about 1.5 GB a day, an estimate from a local trial.
- Four large downloads (a program, a model or a snapshot) run at a time, for everyone together. The next one is told to try again in a minute.
- Switched off, `/sync` answers 404. Operators' nodes wait and try again, and machines that write answers can't fetch the chain's files.
- `TERMINAL_OPERATORS_ODD_AFTER` (3) is how many times a listed operator may stand alone about a block before it leaves the list. `TERMINAL_OPERATORS_MAX_MB` (1,024) is where the log stops taking reports.

### Private questions

Not for real people yet: [what has to be done first](../../../packages/private-question/README.md#what-was-decided-2026-12-29). To try it on a copy of the server that nobody else uses:

1. Start eight machines or more ([how](../private-questions/README.md#run-a-machine)). Each prints one line, and tries again every 10 seconds until it is listed.
2. Put the lines in `machines.jsonl` and some questions with known answers in `known-questions.jsonl`, both in one folder on the service's disk ([what goes in them](../private-questions/README.md#open-it)). Set `PRIVATE_QUESTIONS` to that folder, and `SITE_URL` to the address the machines join. A key lasts as long as its machine runs, so keep the machines on.
3. `privateMachines` in `/feed/health` counts the ones that are here.

To close it again, unset `PRIVATE_QUESTIONS`. Questions that are waiting are forgotten.

### Post-quantum keys

`POST_QUANTUM_KEYS=1`. The story and its voices then sign with two keys each, and the chain checks both. **It can't be undone.**

1. Rehearse it: `node packages/model/scripts/story-check.ts --pq-upgrade --turns 3`.
2. [Back up the volume](#back-up), and try restoring it once.
3. Set the variable, deploy, and watch `/data/chain/node.log`. If the new version can't run the chain's blocks again, it stops before it changes anything, and the old version keeps working. Once the log says `post-quantum keys start with the next block, slot N`, there is no way back.
4. Railway's log then says `post-quantum keys: the story key and 4 voices sign with Ed25519 and ML-DSA-44`.
5. Back up the volume again. It now has new keys in `/data/chain/keys`.

The chain stays the one registered on Solana.

| File in `/data/chain/keys` | If it is lost |
|---|---|
| `story.pq.json` | The server doesn't start, and names the file. Put it back. If it is gone for good, so is the chain |
| `voice-<id>.json`, `voice-<id>.pq.json` | The voice gets a new pair by itself. The old files are kept as `*.lost-<time>` |
| `steps.json` | It owns nothing. It pays for the model's steps |

### The model lane

The live chain has the lane since block 4,047,724 (2026-12-18), with `MODEL_LANE=1`, `LANE_AUTHORITY` and `LANE_MAX_POSITIONS=32768`. For the test network, the node stays on the service's own processor and reads every machine's answer again ([decisions 3 and 4](../../../docs/model-lane.md#decisions)).

If `MODEL_LANE` is unset later, the story goes back to its old way of writing, on the same chain. The lane stays on the chain.

To have another chain take it on, **which can't be undone**:

1. [Back up the volume](#back-up), and try restoring it once.
2. Set `LANE_AUTHORITY` to the address of the key that will add models. Keep the key itself off the service.
3. Set `LANE_MAX_POSITIONS`: how many words, read plus written, one block's answers may hold. No model with a longer context can ever be added, so use the longest a later model should have, such as 32768. Unset it is 4,096. A higher number also lets a block hold more work, which every operator runs again.
4. Tell operators on the Operators page, days ahead, that they need a `neuron-node` from 2026-12-17 or later, started with `--accept-upgrades`. Any other stops when the lane starts.
5. Leave `LANE_FROM_SLOT` unset, and the lane starts with the next block. With a later block, **the whole server is down until that block:** `/feed`, `/rpc` and `/sync` as well as the story. A day's notice given this way is a day without the site's live pages. `getSlot` on `/rpc` gives the block now, and a day is about 216,000 blocks.
6. Make sure there is memory for the story's model twice.
7. Set `MODEL_LANE=1` and deploy. The story starts a new chapter.

Railway's log then says `model lane: since block …` with the chain's rules at every start. It also says when `LANE_AUTHORITY` or `LANE_MAX_POSITIONS` does nothing, because the chain has other rules already. `LANE_GPU=1` writes the answers on a graphics card, with a node built for it.

### Bigger models

Qwen3-8B, 14B and 32B need the chain's [rules for bigger models](../../chain/README.md#bigger-models). `LANE_BIGGER_MODELS=1` gives the chain those rules, **for good**. It needs the lane. A new chain has them from its first block. A kept chain has them from the block `LANE_BIGGER_MODELS_FROM` names, or from its next block when that is unset. Blocks before it stay as they were, and the server runs as before until then.

1. [Back up the volume](#back-up).
2. Pick a block a day or so ahead. `getSlot` on `/rpc` gives the block now, and a day is about 216,000 blocks. A block that has passed by the time the server starts stops the server, and the log says so.
3. Tell operators on the Operators page that they need a `neuron-node` with bigger models, started with `--accept-upgrades`, before that block. Any other stops there.
4. Set `LANE_BIGGER_MODELS=1` and `LANE_BIGGER_MODELS_FROM` to that block, and deploy.

The log says `bigger models start with the block at slot …` at that start, and at every later start when they start or that the chain has them. After that first start `LANE_BIGGER_MODELS_FROM` does nothing. `LANE_BIGGER_MODELS_FROM` without `LANE_BIGGER_MODELS=1` stops the server. A model announced for an earlier block waits for this one, and `neuron-node model announce` says so before it sends.

### Adding a model

Announce the model from the computer that holds the key `LANE_AUTHORITY` names, with a `neuron-node` built there. **The key never goes on the service.** The file can then be sent from any machine that has it.

1. Check that the volume has room for the file and 2 GiB more, and the service has memory for the model.
2. Announce it, then send the file:

   ```bash
   neuron-node model announce model.nllm --authority key.json --rpc https://neuronnetwork.dev/rpc
   neuron-node model upload model.nllm --authority key.json --to https://neuronnetwork.dev
   ```

   Without `--authority`, the upload runs from any machine with the file, once the model is announced: a 33 GB file needn't be downloaded to the computer with the key. The node takes one such sender at a time, and throws the file away unless the whole of it is the announced one ([what a stranger can still do](../../../docs/model-lane.md#sending-a-file-without-the-key)).

   The announcement doesn't need the file either. On the machine that has it, write its facts, a few hundred bytes with nothing secret in them. Copy them to the computer with the key and announce from them there, then upload from the machine with the file:

   ```bash
   neuron-node model show --json model.nllm > facts.json                                             # where the file is
   neuron-node model announce --facts facts.json --authority key.json --rpc https://neuronnetwork.dev/rpc   # where the key is
   neuron-node model upload model.nllm --to https://neuronnetwork.dev                                 # where the file is
   ```

   It is the same announcement as from the file, with the same slot and warnings. A facts file that doesn't parse, or whose sizes don't add up, is refused before anything is sent ([what is checked](../../../docs/model-lane.md#announcing-from-the-facts)).

   The announce command picks the slot the model goes live from, far enough ahead for operators to download it: twice the time the file takes at 10 MB/s, and at least an hour. It prints the slot and about when that is in UTC before it sends anything. It also says so first if the chain's rules at that slot refuse the file, as they do a file that needs [bigger models](../../chain/README.md#bigger-models) before the chain takes them on. `--from-slot S` sets the slot by hand instead, and is needed when the chain's pace can't be read.

   If the upload is cut off, run it again: it goes on from there.
3. To offer it to readers, put its tokenizer and config in the image unless they are there already (the [Dockerfile](../../../deploy/terminal/Dockerfile) fetches Qwen3-4B's).
4. Add an entry to the file `TERMINAL_CHAT_MODELS` names, and deploy:

   ```json
   { "id": "smollm2", "model": "smollm2-360m-instruct", "name": "SmolLM2 360M", "line": "Small and quick.", "address": "<model address>", "holders": true }
   ```

   `model` is its name in `fetch.sh`. `address` is its address on the chain, left out for the story's own model. `holders` keeps it for NEURON holders, unless `gate-access.json` says otherwise. An optional `system` replaces the system message.
5. The log says `<id> (<address>) is open on readers' terminals`, or why not. It tries again every five minutes. The tokenizer has to be that model's own.

A live model can't be changed or removed ([the chain's rules](../../chain/README.md#adding-a-model)). The key pays small fees on the chain. The story gives it 1 SOL of that chain at a start when it holds under 0.1.

### Answers written on other machines

Other people's machines can write answers on the lane. The node reads each answer again before a block holds it, so a wrong one never gets in ([how it works](../../chain/README.md#answers-written-on-other-machines)). It needs the lane and `OPERATORS=1`.

**Set it up.** Set `LANE_INVITE_KEY` to the address of a key made for this alone. That key can't take work itself. `LANE_OPERATORS` can hold the first machines' addresses. It is read until the node has a list of its own.

**Let a machine in, or take it out.** Its owner starts it with `neuron-node write --for https://neuronnetwork.dev --data-dir D --models A,B`, which prints its address and asks to join. From your own computer, with no restart:

```bash
neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --requests
neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --add ADDRESS
neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --remove ADDRESS
```

`--requests` lists who is waiting, oldest first. A request proves nothing about the machine. A machine that is taken out gets no more work, and what it held goes back in the queue. After three wrong answers a machine gets no more work by itself.

**Machines linked to a wallet.** These are let in and paused by the [wallet gate](#models-for-neuron-holders), so the gate and `READER_TERMINAL=1` have to be on. Make a key for this alone. Give it as the file `LANE_GATE_KEY_FILE`, or as its JSON in `LANE_GATE_KEY` where there is no place for a file, never both. It takes no work and changes no list. Every `LANE_GATE_SECONDS` (30, from 1 to 120) the server tells the node which wallets pass. **While nobody tells the node, it gives every linked machine no work.**

**Who writes what.** The story stays on the service's own node. Readers' chats go first to a machine that has their model, and the service's node writes one after 2 seconds if none took it. With `LANE_WRITE_HERE=0` the service's node writes nothing, so the story stops whenever no machine is running.

**Ask for a newer version.** Set `LANE_OLDEST_VERSION` to the oldest `neuron-node` that gets work and the day that starts, such as `0.2.0 from 2027-01-15` (UTC), then deploy. Until that day, older machines keep working and their logs name it once a day, but 0.1.0 can't hear it, so tell those owners yourself. The day before, look at the Operators page for machines still marked as older. Unset, every version gets work.

**Stop it.** Unset `LANE_OPERATORS`, `LANE_INVITE_KEY`, `LANE_GATE_KEY`, `LANE_GATE_KEY_FILE` and `LANE_WRITE_HERE` together, then deploy. Unsetting `LANE_OPERATORS` alone leaves machines writing while `LANE_INVITE_KEY` is set, because the node goes on with its own list. If a gate key or `LANE_WRITE_HERE=0` is left without the first two, the server doesn't start. After this the service's node writes every answer itself.

The node's files for this are `lane-*.json` in `/data/chain/data`.

### The story on Solana

`STORY_PAGES=1`. About once an hour the server posts the story's new lines to Solana, through the [neuron_record](../../../programs/neuron_record/README.md) program. They leave out a reader's own question and wallet address. It is on since 2026-12-12, on devnet.

It costs about 0.004 SOL a day in fees. If a page can't be sent, the story goes on and the page is tried again. `pages.problem` in `/rpc/info` says why.

To switch it on:

1. The program has to be on that network. Make a key for posting alone, and start the record once, from your own computer, with the key that can upgrade the program. **That key stays off the server.**

   ```bash
   solana-keygen new --no-bip39-passphrase -o ~/.config/neuron/story-recorder.json
   node apps/api/scripts/pages-post.ts init --rpc <Solana RPC URL> --admin <the upgrade authority's keypair> \
     --recorder $(solana-keygen pubkey ~/.config/neuron/story-recorder.json)
   ```

2. Give the new key some SOL. 1 SOL lasts more than 200 days.
3. Set `STORY_PAGES=1`, `PAGES_RPC_URL` and `PAGES_KEY` (the JSON in the new key's file), and deploy. The first start posts everything the record holds, oldest first.

Solana's public address limits requests, so a page takes minutes there. A provider's address doesn't, and the log shows its host and nothing more. Optional: `PAGES_KEYPAIR` (a file in place of `PAGES_KEY`), `PAGES_ID` (the story's number, 1), `PAGES_PROGRAM` (the program's address), `PAGES_PRIORITY` (a priority fee, in micro-lamports per compute unit).

To check the pages from outside, run `node apps/api/scripts/pages-check.ts --rpc <Solana RPC URL>` ([what it proves](../../../programs/neuron_record/README.md#what-it-proves-and-what-it-doesnt)). To stop, unset `STORY_PAGES` and deploy. What is on Solana stays.

### Checkpoints on Solana

The node can post the chain's state to the `neuron_settlement` program about once a minute, for about 5,000 lamports each time.

| Setting | What it is |
|---|---|
| `SETTLEMENT_RPC_URL` | Solana's address, such as `https://api.devnet.solana.com`. It switches checkpoints on. A key in it is never written to the volume |
| `SETTLEMENT_SEQUENCER_KEY` | The key that signs and pays, as JSON. It needs a little SOL. It is kept off the volume. `SETTLEMENT_SEQUENCER_KEYPAIR` names a file instead |
| `SETTLEMENT_CHAIN_ID` (1) | The number the chain is registered under. **With another number, change `--chain-id` in `apps/site/operators/index.html` too,** or operators' nodes stop |
| `SETTLEMENT_EVERY_BLOCKS` (150) | How often it posts |

**Register a chain.** This is done once for each chain, from your own computer, with the settlement program's admin key (the one that can upgrade it). **That key never goes on the server.** Start the chain without `SETTLEMENT_RPC_URL`, register it, then set `SETTLEMENT_RPC_URL`: with it set and no chain on the volume, the server doesn't start. While a chain isn't registered the node logs `not initialized` and waits.

1. Take `genesis.blockhash` and `genesis.stateRoot` from `https://neuronnetwork.dev/rpc/info`.
2. Write `settle.toml`:

   ```toml
   data_dir = "unused"

   [settlement]
   solana_rpc_url = "https://api.devnet.solana.com"
   chain_id = 1        # the same number as SETTLEMENT_CHAIN_ID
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

It is older than its source on purpose: **replacing it makes a new chain.** It is for this service. The tests need a new build, and fail with this one. To replace it anyway:

```bash
npm run model:build-programs
cp apps/chain/target/deploy/neuron_llm_rollup.so apps/api/deploy/
shasum -a 256 apps/api/deploy/neuron_llm_rollup.so   # put it in the line above
```

## When something is broken

Look at Railway's log for the service, then at `/data/chain/node.log`. If a deploy caused it, [go back a version](#go-back-a-version) first and look for the cause after. Don't delete anything on the volume to get it running.

| What you see | What to do |
|---|---|
| `the chain in … can't carry on: …` and the server stops | The chain reports to Solana, and nothing is deleted. If the message says that the program or the model changed, [go back](#go-back-a-version) to the version before. If it says `is missing`, the volume isn't mounted at `/data`, is empty or lost a file: look at the volume and `TERMINAL_WORK` first, then [restore](#restore) a backup. **Never unset `SETTLEMENT_RPC_URL` to get past it:** the server then starts and deletes the chain |
| `the story saved in … can't be read: …` and the server stops | The file is damaged or from another version, and it stays as it is. If a newer version wrote it, deploy that version again. If not, [restore](#restore) a backup. Deleting the file starts the story over at turn 1 |
| `SETTLEMENT_RPC_URL needs --keep-chain` | The start command lost `--keep-chain`. Nothing is deleted. Put it back, or empty the start command to use the image's own. **Never unset `SETTLEMENT_RPC_URL`:** the server then starts and deletes the chain |
| `a new chain: …` | The program or the model changed, the start command lost `--keep-chain`, or there was no chain. The old chain is deleted. **Hold off on a restore:** the version that runs now would delete the restored chain too. Follow [Restore](#restore) from its first step, which puts the right version back before the volume |
| `… is genesis version …, this neuron-node uses …`, or an older version can't open the chain | The chain took on the lane or post-quantum keys. Deploy the newer version again, or [restore](#restore) a backup from before it |
| `post-quantum keys: the story key … has a post-quantum key registered` | `story.pq.json` is gone or is another key's. [Put the right one back](#open-the-files-on-the-volume) in `/data/chain/keys` |
| Any other message that names a setting | Correct that setting. After a machine setting was unset, see "Stop it" under [Answers written on other machines](#answers-written-on-other-machines) |
| `turn … failed (…/5)` | The node starts again and the chapter starts over. After five in a row the server stops, and Railway starts it again. The cause is in `node.log` |
| `the node didn't stop in time` | The next start runs up to 1,000 blocks again. Check `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30` |
| The site answers `503` with `"error":"down"` | The server is starting, or has stopped. During a deploy, wait a minute |
| `wallet gate (closed): …` | A provider's setting is unset. See [Models for NEURON holders](#models-for-neuron-holders) |
| A gated model turns everyone new away | Look at `holders.feed` in `/feed/health`: both providers may be down |
| Linked machines get no work | Nothing tells the node which wallets pass. Check the gate key, `READER_TERMINAL` and the providers |
| `pages.problem` in `/rpc/info` | It says why a page can't be sent. The key may be out of SOL |
| `settlement: … is not initialized` in `node.log` | [Register the chain](#checkpoints-on-solana) |
| `this data dir diverged from the settled chain; not posting` in `node.log` | The chain differs from the one Solana has checkpoints of, as after a restore. The server goes on without checkpoints. See "After a restore" under [Restore](#restore) |
| Two operators say the same block differs | It may be real. Compare their reports in `/feed/operators` with the live chain's block |
