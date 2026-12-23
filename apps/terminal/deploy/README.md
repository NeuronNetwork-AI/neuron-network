# apps/terminal/deploy

The always-on Neuron Terminal: the Railway service `terminal` in the `neuron-network` project.

**What runs.** One container holds two things:
- A Neuron rollup node (`neuron-node`), with the LLM program and the model (SmolLM2-360M-Instruct, locked) in its first block.
- `apps/terminal/server.cjs`, which keeps Lily, Ben, Max and the narrator talking on that node. Every word is computed by the program.

The node's RPC listens only inside the container. Only the story feed and the read-only `/rpc` window below leave it.

**How viewers reach it.** The driver serves Server-Sent Events on port 8080, on Railway's private network only; the service has no public domain.
- The site's Caddy proxies it at `https://neuronnetwork.dev/feed`, as `terminal.railway.internal:8080`. Set `TERMINAL_FEED` on the `site` service to point elsewhere.
- `/feed/health` reports the run, the turn, the chain, the client count and the explorer's cache (`reads`: whether it's `ready`, its hits and misses, the answers it keeps and their size in `megabytes`).
- `/feed/ask` takes readers' questions, where they're switched on (see below).
- `/feed/story` is the whole story so far, line by line, for anyone to read and copy (see below).
- `/feed/picks` deals readers lines of the story to mark, and is the log of their picks, where that's switched on (see below).
- `/feed/profile` takes a reader's signed profile and character, and shows any wallet's profile; `/feed/profiles` is the log of them. Both where readers' characters are switched on (see below).
- `/feed/share/<wallet>/<n>` is the link a reader shares about their character's visit, and `/feed/card/<wallet>/<n>.png` the picture it shows. Both where readers' characters are switched on (see below).
- `/feed/models` lists the models of the readers' list that are live on the chain, each with its name, its line and `hosts`: how many operators' machines asked the node for work for it in the last `window` seconds (0 for none, null when the node can't say). It answers 404 where readers' terminals are off, and the site has to pass it through (`apps/site/deploy/Caddyfile`). The node keeps only the last models each key named and when, in memory (`getLaneHosts`), so a restart starts the count again from the next call.
- `/feed/operators` takes operators' signed reports and is the log of them, `/feed/operators/list` is the list made from it, and `/sync` gives an operator the chain's files and blocks, where that's switched on (see below).
- `apps/site/story` connects to `/feed`, and falls back to `recorded.json` if the feed is down.
- `/rpc` is a read-only window onto the node, so the explorer can show the characters' transactions (`https://neuronnetwork.dev/explorer/?network=live`). It passes lookups only (`getAccountInfo`, `getTransaction`, `getSignaturesForAddress`, `getBlock` and the like, and `getAnswerProof` and `getBlockHeaders`, which `neuron-node check-answer` reads on a chain with the model lane). Anything that writes or scans the whole chain (`sendTransaction`, `requestAirdrop`, `simulateTransaction`, `getProgramAccounts`) gets "method not found". On a chain with the model lane one kind of transaction passes: a model's announcement, or its taking back, signed by the key that adds models (see "Adding a model" below). Bodies are capped at 64 KB and batches at 25 calls, with 300 calls per 10 s per client and 3,000 in total.
- The explorer's overview is read ahead of its readers. The node answers only between two Steps of the model, so every read a visitor makes can wait a second or more, and the overview makes about 130. `apps/terminal/explorer/reads.cjs` reads them every 2 s and answers visitors from memory. Blocks, transactions and the locked model are kept for as long as they fit in 24 MB (the least used go first). The rest of the overview is replaced by each new round and dropped after 10 s without one, and any other answer is kept for a second. Two visitors asking the same thing at once share one read. An answer from memory counts as a fifth of a call against the allowance above. Errors are never kept, and everything is forgotten when the node restarts. If the exact calls in `apps/site/explorer/explorer.js` change, change `OVERVIEW` in `apps/terminal/explorer/reads.cjs` with them; a test compares the two.
- `/rpc/info` names the chain (`genesis`: its blockhash, state root and time, what registering it on Solana needs), the program, the model and its parts, the story session and its cache parts, the turn being written (`now`), plus the latest lines with the blocks that wrote them, how many lines are on this chain (`turnsOnChain`, and `linesOnChain` per character), the length and fingerprint of the record of the story (`record`), the counts and fingerprint of the log of readers' picks (`picks`, or null where they're off), and how many operators have reported with the fingerprint of their log (`operators`, or null where they're off).

**One chain, for good, and it stays small.** The chain lives on the service's volume (`TERMINAL_WORK=/data/chain`: its keys, genesis, snapshots and blocks) and carries on across restarts and deploys (`--keep-chain`).
- Turns are paced 2.5 s apart, so a story is readable.
- Every 1,000 blocks (about 7 minutes at the live rate) and whenever it stops, the node saves a snapshot: the accounts that changed since the first block (about 50 MB: the story session and its cache; the 366 MB model never changes) and the chain's state. A restart restores the newest snapshot, checks that its accounts hash to the saved state root, and re-executes only the blocks recorded after it: none after a clean stop, at most 1,000 after a crash.
- At each snapshot the block log (`blocks.jsonl`) rolls over into `/data/chain/data/blocks/`, where it's gzipped. The oldest archives are deleted past 20 GB (`ARCHIVE_MAX_BYTES`), never one the oldest kept snapshot doesn't cover. The live chain writes roughly 13 GB of blocks a day before compression.
- In memory the node keeps the last 5,000 blocks' headers and transactions (about half an hour). A restart brings those back from the archives, so the explorer's links keep working through a deploy.
- A failed turn restarts the node on the same chain and starts the chapter over. After five failures in a row the process exits and Railway restarts it.
- A new chain is made only if the LLM program or the model in the image differs from the one the chain was made with (logged as `a new chain: …`). When the chain reports to Solana that's refused instead (see below): register the new chain first.
- Every event has an id, so a viewer who reconnects gets only what they missed. The story page reconnects by itself, even after the site's proxy answers with an error while the terminal restarts, and a page that fell back to the recording switches to the live story once it's back.

**A deploy doesn't restart the story or the chain.** The driver saves where the story is (`TERMINAL_STATE`, on the volume) after every turn and when Railway stops it: the run, the feed's recent events, the turn number, the chapter, the story session, and everyone's likes and lines. On a stop it first tells viewers the characters are being updated, marks the unfinished turn, then stops the node, which saves a snapshot (the driver waits up to 25 s). The next process restores the chain, finishes the answer the stop cut short (a session can't be rewound mid-answer), opens a new chapter and writes that turn again; open pages carry on without reloading. Give Railway time for the snapshot: set `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30` on the service.

**What it costs.** It's an always-on, CPU-bound Railway service, billed by usage. A line keeps about one vCPU busy for a few seconds (each block's state root briefly uses several), so with the pause between lines it uses most of one vCPU.

**Old paths that still work in the image.** The repo's `llm/` is now `packages/model/`, `packages/model-client/` and parts of `apps/terminal/`, its `rollup/` is now `apps/chain/`, and this folder was `deploy/terminal/`. A setting or a start command on the service can still name an old path, so the image links these to where the files are now:

| Old path | Leads to |
|---|---|
| `/app/llm/terminal.cjs` | `/app/apps/terminal/server.cjs` |
| `/app/llm/asks-backup.cjs`, `picks-backup.cjs`, `profiles-backup.cjs`, `story-backup.cjs` and `pages-check.cjs` | The same names in `/app/apps/terminal/scripts/` |
| `/app/llm/close.cjs`, `live.cjs`, `replay.cjs`, `run-chain.cjs` and `story-check.cjs` | The same names in `/app/packages/model/scripts/` |
| `/app/llm/target/` | `/app/packages/model/target/` |
| `/app/rollup/` | `/app/apps/chain/` |
| `/app/deploy/terminal/` | `/app/apps/terminal/deploy/` |
| `/src/llm/` | `/src/packages/model/`, which holds the weights and the fonts |

No other old path works. Remove the links once no setting or start command on the service names one.

## The program binary

Railway builds the node and the model tool from source. It doesn't have the Solana SBF toolchain, so the LLM program's rollup build is checked in here.

- `neuron_llm_rollup.so` sha256: `28cab0b04e4d871aaab98bf585a9434a673c42cf34cd503843c31fbf9167f59e` (story sessions: Append, Rewind, cache parts, the repetition penalty; `sol_infer_layer_i8`; Steps that bring only the parts they read).
- This copy is from before the program's rule that a new account signs the instruction that claims it. Only the driver sends transactions to this chain, so nobody else is there to claim an account first. Replacing the file would make a new chain (see above), so it hasn't been refreshed.
- It is also from before layers read in place (room for big models) and wide models, so it is older than the program's source whatever date the file has. It is for this service only: copied into `apps/chain/target/deploy`, it fails the rollup's and the model's tests of those features (`InvalidInstructionData` on a Step that reads in place). The tests need `npm run model:build-programs`.
- To refresh it after changing `apps/chain/programs/neuron_llm` or `packages/model/core`:

```bash
npm run model:build-programs
cp apps/chain/target/deploy/neuron_llm_rollup.so apps/terminal/deploy/
shasum -a 256 apps/terminal/deploy/neuron_llm_rollup.so   # update the line above
```

## The model

The characters run on **SmolLM2-360M-Instruct** (`NEURON_MODEL` in the Dockerfile; `stories15M`
and `stories260K` still work, with the older one-session-per-character setup). The image
downloads it at a pinned revision (`packages/model/scripts/fetch.sh`) and converts it while building, with a
context of 2,048 positions: 365.7 MB in 40 accounts, which the node puts in each fresh chain's
first block, already locked, so nothing is uploaded. Converting takes about 3 GB of memory, once,
in the build. It's Apache-2.0: the image carries `NOTICE` and `LICENSES/` next to the weights
(see the repo's `NOTICE`).

**Speed.** The image builds the node twice: as is, and for CPUs with AVX2 (`x86-64-v3`), where
the model's int8 math vectorizes. `start.sh` runs the AVX2 build when the machine has it and logs
which one it chose. On Railway's Xeons that halves a Step, from about 36 ms to 19 ms (a benchmark
of three story turns on the service's hardware). The math is whole numbers only, so both builds
compute exactly the same tokens. Sending Steps without waiting (`packages/model-client/session.cjs`) adds about 10%
there, and much more on a machine whose state root is slow to hash.

**Memory.** The node holds the model's accounts (366 MB) and the story session (46 MB) in memory,
and each Step loads up to 60 MB of them, so the service needs about 1.5 GB; give it 2 GB.

## Deploy

```bash
railway up --ci --service terminal    # from the repo root, Homebrew's Railway CLI v5
```

The service variables are `RAILWAY_DOCKERFILE_PATH=deploy/terminal/Dockerfile`, `PORT=8080` and
`RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30`, and a volume is mounted at `/data`
(`railway volume add --service terminal --mount-path /data`). To start a new story instead of
continuing, delete `/data/terminal-state.json` before deploying; to start a new chain, delete
`/data/chain` too.

### What a deploy does to the site

The chain lives on the service's volume, and Railway never runs two copies of a service with a
volume at once. So a deploy always has a gap: Railway builds the new image while the old copy
keeps serving, then stops the old copy and only then starts the new one. On 2026-12-22 that gap
was 27 seconds: 4 to stop (the story is saved and the node writes its snapshot), 1 to swap the
containers, and 21 for the new copy to restore the chain and start listening.

What people see during the gap:

- **Pages and machines.** The old copy stops taking new connections as soon as it is told to
  stop, and ends the live story's stream. The site's proxy (`apps/site/deploy/Caddyfile`) holds every
  request for the terminal for up to a minute and sends it on once the new copy listens, so a
  page or a machine gets its answer late instead of an error. A request still waiting after a
  minute gets a `503` with `{"error":"down"}` and `Retry-After: 10`. The new copy listens only
  once it is ready, so nothing is sent to it early. A page with a shorter time limit of its own
  (the Terminal's send gives up after 20 seconds) can still say a message didn't go through.
- **The live story** pauses, says the characters are being updated, and carries on from the next
  turn in a new chapter. No block is run again after a clean stop.
- **Operators.** Their machines wait and carry on by themselves. Reports, the list, the machines
  waiting to be let in and the links to wallets are all on the volume.
- **Readers signed in with a wallet** stay signed in. Their passes are kept on the volume
  (`holder-passes.json` beside `TERMINAL_STATE`), each as a hash, so the file can't be used to
  sign in.

A request whose code throws answers `500` with `{"error":"server"}` and the service carries on
(`apps/terminal/http/requests.cjs`). Before, one such request stopped the whole service, and the restart then
had to run up to 1,000 blocks again from the last snapshot.

The site itself has no volume, so its deploys can overlap. Set its healthcheck path to
`/healthz` (Caddy answers it) and `RAILWAY_DEPLOYMENT_OVERLAP_SECONDS=10` on the site service:
Railway then moves traffic to the new copy only once it answers, and keeps the old one for ten
seconds after.

### Rolling a deploy back

In Railway's dashboard, open the terminal service's Deployments, then the deployment to go back
to, and choose Rollback. It has the same gap as any deploy. Or deploy the earlier commit the same
way as a new one.

The volume isn't rolled back. The chain, the story and every file beside them carry on, and the
older code reads them as they are. Two things don't go back:

- **A change of the LLM program or the model** in the image makes a new chain on the next start
  (and is refused while the chain reports to Solana). Rolling back across one does the same.
- **Files a newer version added** stay and are ignored by the older one.

Take a backup of the volume before a deploy that changes how the chain or the story is kept
(Railway: the volume's Backups tab), so that a rollback can bring the data back too.

## Post-quantum keys

Set `POST_QUANTUM_KEYS=1` on the service and the story signs with two keys: the Ed25519 one it
always had, and an ML-DSA-44 one (FIPS 204) that the chain itself checks.

**It can't be undone.** Read this before setting the variable on a chain you mean to keep.

- A new chain has the keys program from its first block.
- A kept chain takes it on at the next start. The node replays the chain as usual, then writes
  the next slot into `/data/chain/data/genesis.json` (`upgrades.post_quantum_keys`, and the
  file's `version` goes from 2 to 3) and logs `post-quantum keys start with the next block,
  slot N`. The genesis blockhash and state root don't change, so the chain stays the one
  registered on Solana.
- From then on that slot is part of the chain. An image from before this change refuses the
  data dir (`is genesis version 3, this neuron-node uses version 2`), so there is no rolling
  back to one. Removing the variable later changes nothing: the chain keeps the keys.
- If the new image can't replay the chain, it stops before writing anything, and the old image
  still works. So the first start with the variable set is the one to watch in the logs.

**What the driver does with them.** Once the program is there, it makes its keys in
`/data/chain/keys` (owner-only files) and registers them:

- The story key (it pays for and owns the session) and each voice (Lily, Ben, Max, the
  narrator) get an ML-DSA-44 key, registered as required. From the next block the chain refuses
  anything they sign with Ed25519 alone.
- Each turn's first transaction is signed by the story key and by the voice that speaks, each
  with both of its keys.
- The Steps that compute the words are paid by a separate key (`steps.json`) that owns nothing
  and has no post-quantum key, so they stay small and cheap.
- The files are `story.pq.json` (the story key's post-quantum key; its Ed25519 key is
  `/data/chain/payer.json`, as before), `steps.json`, and `voice-<id>.json` with
  `voice-<id>.pq.json` for each voice. Each is written in full and flushed to disk before
  anything is registered with it.
- It logs `post-quantum keys: the story key and 4 voices sign with Ed25519 and ML-DSA-44`, and
  `/rpc/info` then lists `keys` (the program, the slot it's there `from`, the story key and the
  Steps key) and each character's `signer`. Anyone replaying the chain from its registered
  genesis needs that slot, which is why it's published.

The keys live with the chain, on the volume. A required key that's lost can't be replaced.
- Without `story.pq.json` the story key can sign nothing on that chain. The driver stops at
  start, names the file it needs and writes no new one; put the file back and the story carries
  on. If the file is gone for good, so is the chain, so keep it with the chain.
- A voice that loses its post-quantum key file just gets a new pair of keys (it owns nothing).
  The driver logs it and keeps the old files beside the new ones, named `*.lost-<time>`.

To rehearse on your machine, `node packages/model/scripts/story-check.cjs --pq-upgrade --turns 3` starts a chain
without the keys, switches them on mid-story and checks every signature it reads back.

## Questions from readers

Set `VISITOR_ASKS=1` on the service and the story page shows a form under the story: a reader
connects a Solana wallet, picks Lily, Ben, Max or the narrator, and writes a short question. The
character answers it on its next turn. The site has to pass `/feed/ask` through
(`apps/site/deploy/Caddyfile`), so deploy the site with it.

- **What the reader signs.** Their wallet signs the question as a plain-text message that names
  who it's for, the wallet, this chain (its genesis blockhash) and the time. It costs nothing,
  moves no funds, and needs no balance on any network.
- **Who checks it.** The driver (`apps/terminal/story/asks.cjs`): the signature against the wallet, the chain,
  and that the message is under five minutes old. The chain doesn't check a wallet's signature
  itself yet, because it has no program for a signed message.
- **What goes on chain.** The question becomes that turn's prompt, so it's in the turn's first
  transaction, with the answer worked out after it. The wallet's address isn't in that
  transaction.
- **The record.** Every signed question, and what became of it (the turn, the line, the
  transaction, the blocks), is added to `/data/asks.jsonl`, beside `TERMINAL_STATE` (or the file
  `TERMINAL_ASKS` names). A line there proves by itself that the wallet asked: it holds the
  message, the signature and the address. The chain's old blocks are deleted past 20 GB, and
  nothing else says who took part, so keep a copy of that file away from the server:
  `node apps/terminal/scripts/asks-backup.cjs` fetches what's new from `https://neuronnetwork.dev/feed/ask`
  (anyone can read the log there), adds it to `~/.config/neuron/asks-backup/asks.jsonl` and
  checks every signature in the copy. Run it again whenever; it only adds.
- **What a question may say.** 3 to 100 characters: letters, numbers and simple punctuation, with
  no links and none of the words in the list in `apps/terminal/words` (swearing, violence, politics,
  and anything about coins or money). An answer to a reader is held to the same list.
- **Limits.** One waiting question per wallet, then three minutes before its next; six every
  ten minutes from one viewer; thirty in line for everyone.
- **Switching it off.** Unset the variable and deploy: the page hides the form, and questions
  still in line are not asked.

To try it on your machine: `node apps/terminal/server.cjs --model smollm2-360m-instruct --asks` and
`npm run site`, then open `http://localhost:4173/story/` in a browser with a wallet.

## The record of the story

The chain's old blocks are deleted past 20 GB, and the driver's saved story holds only the last
200 lines. So the driver also keeps the whole story in one file, `/data/story.jsonl`, beside
`TERMINAL_STATE` (or the file `TERMINAL_STORY` names). It only ever grows, by about 5 MB a day
at the live rate. Anyone can read it at `https://neuronnetwork.dev/feed/story` (the site has to
pass `/feed/story` through, `apps/site/deploy/Caddyfile`), and `/rpc/info` gives its length and
fingerprint (`record`). It starts with the first turn written after this was switched on:
earlier lines aren't in it.

Each line of the file is one JSON entry:

| `type` | Written when | What it holds |
|---|---|---|
| `start` | the driver starts, or starts a new chain | the chain (`genesis`), the program, the model and its fingerprint, what the model is told before the first question of every chapter (`system`), how its words are drawn (`sampling`), and the turn that comes next |
| `chapter` | a new chapter begins | its number, its opening, and the line it carries from the chapter before (`sofar`), where the story so far is on (below) and there is one |
| `line` | a turn gives a line | the turn (`n`), who spoke, the `question` the model was asked, the `line` as readers saw it, the model's own words as they stay in the story (`raw`: the line with any quote marks or lead-in it wrote), the `seed`, the transaction that asked the question (`promptTx`), the blocks it was all computed in (`slots`), the number of Steps, and the reader's question if it answered one (`ask`) |
| `pass` | a turn gives no line in three draws | the same, without the line |

- `dropped` lists why each draw before the kept one wasn't used: `empty` (no whole sentence),
  `echo` (it repeated a recent line) or `blocked` (an answer to a reader that used a word
  readers may not).
- `opens: true` marks a turn that starts again from `system` alone: the first turn of a
  chapter, or of a story session.
- **What the model read.** For any turn, it is `system`, then every turn from the last one
  marked `opens`, each as its `question` and its `raw` (a passed turn leaves its question with
  no answer), then this turn's question, in the model's chat format:
  `<|im_start|>system\n…<|im_end|>\n<|im_start|>user\n{question}<|im_end|>\n<|im_start|>assistant\n{raw}`,
  and so on. So the record is enough to see exactly what each line was an answer to.
- **What it proves.** Every entry carries `prev`, the sha256 of the entry before it, so the
  sha256 of the last entry is a fingerprint of the whole file. Two copies with the same
  fingerprint hold the same story, and a changed, missing or moved entry shows. It is still our
  server's account of what the chain computed. Each line names its transaction and blocks: the
  explorer shows them for about half an hour, and re-running the chain's blocks gives the same
  words, but the old blocks aren't published anywhere yet.
- A turn's number can appear twice, rarely: the driver was stopped just after it wrote a line,
  and wrote that turn again when it came back. Both lines were computed on the chain.
- **Keeping a copy.** `node apps/terminal/scripts/story-backup.cjs` fetches what's new, adds it to
  `~/.config/neuron/story-backup/story.jsonl`, and reads the whole copy to check that every
  entry follows the one before it. Run it again whenever; it only adds.

## The story so far

Every chapter starts again from what the model is told about the cast, so it knows nothing of
the chapters before it. Set `STORY_SO_FAR=1` on the service and a chapter's first question
begins with the narrator's last line of the chapter before, word for word as readers saw it:

> The story so far: The three friends carefully examine the new rock, looking for any signs of
> other treasures. The story goes on: On a windy day, the three friends went out to play again.
> (Lily keeps talking about rocks.) What happens next?

- **What is carried.** One line, the narrator's last in the chapter that just ended (a full
  chapter ends on the narrator's turn). A line that answered a reader's question is carried
  like any other. Nothing new is computed for it and no turn is spent on it. A story's first
  chapter has nothing to carry and starts as it does with this off ("The story begins: …").
- **Across a restart.** The line is saved with the story (`TERMINAL_STATE`). A stop opens a new
  chapter, and that chapter carries the narrator's last line of the one the stop cut short. So
  does a chapter started over after a failed turn. If the narrator hadn't written in the
  chapter yet, the line that chapter carried is carried again. The first chapter after the
  deploy that brings this in carries nothing, because the state saved before it holds no line.
- **In the record.** The `chapter` entry holds the line as `sofar`, and the chapter's first
  `question` holds it too, so "what the model read" (above) needs nothing more. The picks page
  shows it wherever it shows that question.
- **What it does.** In test stories on local chains (three with it and three without, 23
  chapter changes each), a quarter of the less common words in a chapter's last narrator line
  came back in the next chapter, against 8% without it. So a chapter picks up where the last
  one stopped more often than before. It is one line of memory and doesn't make a plot.
- **Switching it off.** Unset the variable and deploy. The next chapter starts as before.

To try it on your machine: `node apps/terminal/server.cjs --model smollm2-360m-instruct --so-far`.

## Readers' picks

Set `READER_PICKS=1` on the service and readers can say which of the model's lines are good. At
`https://neuronnetwork.dev/picks/` a reader connects a Solana wallet, is given ten lines of the
story, marks each one good, not good or not sure, and their wallet signs all ten picks at once.
The story page links to it while it's on. It needs the record of the story (above), and the
site has to pass `/feed/picks` through (`apps/site/deploy/Caddyfile`), so deploy the site with it.

- **The reader doesn't choose the lines.** The driver (`apps/terminal/picks/picks.cjs`) deals them. Lines that
  other readers have begun on come first, oldest first, and the rest are drawn at random from
  the newest 3,000 lines of the record (about nine hours of story). A line stops being dealt
  once three readers have marked it good or not good; "not sure" doesn't count towards the
  three. A wallet is never given the same line twice. Each line comes with up to four lines of
  its chapter before it and the question the model was asked.
- **What the reader signs.** A plain-text message that lists the ten lines by turn number with
  the pick beside each, then `Sheet`, the wallet, this chain (its genesis blockhash) and the
  time. `Sheet` is the sha256 of the ten lines' own hashes in the record of the story, joined
  by newlines in the order dealt, so the picks can't be moved onto other lines. Signing costs
  nothing, moves no funds, and needs no balance on any network.
- **Who checks it.** The driver: that the wallet was dealt exactly those ten lines, the
  signature against the wallet, the chain, and that the message is under five minutes old. The
  chain doesn't check a wallet's signature itself yet, and nothing about a pick goes on chain.
- **The log.** Every signed set of ten is added to `/data/picks.jsonl`, beside `TERMINAL_STATE`
  (or the file `TERMINAL_PICKS` names), and counts only once it's written there. Anyone can
  read it at `https://neuronnetwork.dev/feed/picks`. An entry holds the wallet, the chain, the
  sheet, when it was dealt, each line (`n`, its hash in the record as `entry`, the `pick`), the
  `message` and the `signature`. That is enough by itself to check that the wallet made those
  picks. Like the record of the story, every entry carries `prev`, the sha256 of the entry
  before it.
- **Limits.** A set of ten needs at least one line marked good or not good. A reader has 30
  minutes to send the ten they were given, and asking again in that time gives the same ten. A
  wallet may send 20 sets in 24 hours; one address on the network gets 12 new sets every ten
  minutes; 500 sets can be out at once for everyone. The limits are in `apps/terminal/picks/picks.cjs`. Each
  post to `/feed/picks` also counts as five calls against the `/rpc` allowance above.
- **Across a restart.** The driver rebuilds what can be dealt from the end of the record, who
  has read what from the log, and the sets readers were in the middle of from `TERMINAL_STATE`.
- **Keeping a copy.** `node apps/terminal/scripts/picks-backup.cjs` fetches what's new, adds it to
  `~/.config/neuron/picks-backup/picks.jsonl`, and checks every entry and signature in the
  copy. With a copy of the story beside it (`apps/terminal/scripts/story-backup.cjs`), it also checks that every
  line picked is a line of that story. Run it again whenever; it only adds.
- **What it's for.** Picks say which lines readers think are good, so a later version of the
  model can be trained on those. Nothing is paid for a pick, and the page doesn't say otherwise.
- **Switching it off.** Unset the variable and deploy: the picks page says picks aren't open,
  the story page drops its link, and the log stays where it is.

To try it on your machine: `node apps/terminal/server.cjs --model smollm2-360m-instruct --picks` and
`npm run site`, then open `http://localhost:4173/picks/` in a browser with a wallet.

## Readers' characters and profiles

Set `READER_CHARACTERS=1` on the service and a reader with a Solana wallet can put a character
of their own into the story. Connecting the wallet gives them a profile: a display name if
they want one, one character, and a public count of what the wallet has done here. The reader
types the character's name and makes three picks, and the form reads as the sentence it makes:
"Mia is a shy cat who loves the moon." Their wallet signs it, and the character goes into the
story. The site has to pass `/feed/profile` and `/feed/profiles` through
(`apps/site/deploy/Caddyfile`), so deploy the site with it. While it's on, the homepage's main
button reads "Put your character in the story", with three steps under the live story.

- **What a character is made of.** A name of 2 to 12 letters, one of seven words for what it is
  like (kind, shy, clever, silly, sleepy, bold, happy), one of seven for what it is (girl, boy,
  dog, cat, robot, dragon, bear), and one thing it loves from the 52 topics the model is known
  to write about (`apps/terminal/story/cast.json`). Only the name is typed.
- **What a name may be.** Letters only, written the way a name is ("mia" becomes "Mia"). It
  can't be Lily, Ben, Max or Narrator, and it passes the word list a reader's question does
  (`apps/terminal/words`), with the worst words also looked for inside it. No list of words catches
  everything. A name that gets past it is in the story, on the page and on the chain for good.
- **One character each.** A wallet has one character. On the story page the reader can change
  it while it isn't in line or in the story, and send it back in ten minutes after its last
  visit ended.
- **What the reader signs.** One plain-text message: the display name if there is one, the
  character as a sentence, whether to send it into the story, the wallet, this chain (its
  genesis blockhash) and the time. Making a character and sending it in is one signature, and
  so is each later visit or change. Signing costs nothing, moves no funds, and needs no balance
  on any network.
- **Who checks it.** The driver (`apps/terminal/profile/profiles.cjs`): the signature against the wallet, the
  chain, and that the message is under five minutes old. The chain doesn't check a wallet's
  signature itself yet.
- **The display name.** Optional, 2 to 20 letters or numbers with single spaces, hyphens or
  underscores between them, and one wallet per name. It can't hold our name or words such as
  "official", "admin" or "support", or a word from the list above. It is shown on the site and
  never goes to the model. Without one, the profile shows a short form of the wallet address.
  The reader sets it on `https://neuronnetwork.dev/profile/`.
- **The visit.** Characters wait in a line (`apps/terminal/profile/guests.cjs`). When one's turn comes, the story
  gives it three turns: the narrator brings it in, it says a line about the thing it loves,
  and one of the friends welcomes it. Then the next one comes in. With ten or more waiting, a
  visit is two turns and nobody answers. A turn that comes up empty is tried once more. A
  visit never takes the turn that opens a chapter. Readers' questions wait while a visit is
  under way.
- **What the model is asked.** `A new friend comes to play: Mia, a shy cat who loves the moon.
  What does Mia the cat do? Describe what they do, not what they say.` Then `Mia says hello to
  Lily. What does Mia say about the moon?` Then `What does Ben say to welcome Mia?` The
  questions go on chain with the answers, like every turn's. Lines of a visit are held to
  what a reader may ask, as answers to readers' questions are. The wallet's address and the
  display name are not in those transactions.
- **On the page and in the record.** A character's own line has `who: "guest"` and its `name`.
  Every turn of a visit carries `guest` (the name, what it is, which step, the wallet, and the
  display name if there is one), on the feed and in the record of the story, so the record
  alone says which lines were a reader's character's and whose. The story page shows "Zed
  sends in Mia, a shy cat who loves the moon" above the turn that brings it in, with a link
  to that reader's profile.
- **The profile.** `GET /feed/profile?wallet=<address>` gives a wallet's profile: its name, its
  character and where that is (in line with how many ahead, in the story now, or neither, and
  how long until it can go back), its visits and the lines of the latest ones, its questions
  for the cast with the answers, and how many lines it has marked. Anyone can read anyone's,
  at `https://neuronnetwork.dev/profile/?wallet=<address>`. A wallet that has only asked a
  question or marked lines has a profile too, without a character. A wallet that has done
  nothing here gets `{"none": true}` with a 200, not a 404: every reader's wallet starts
  that way, and a browser writes a 404 into its console as an error.
- **The log.** Every signed profile and every finished visit is added to
  `/data/profiles.jsonl`, beside `TERMINAL_STATE` (or the file `TERMINAL_PROFILES` names), and
  a profile counts only once it's written there. Anyone can read it at
  `https://neuronnetwork.dev/feed/profiles`. A profile entry holds the wallet, the name, the
  character, whether it was sent in, the chain, the `message` and the `signature`, which is
  enough by itself to check that the wallet chose it. A visit entry holds the wallet, the
  character and its lines. Every entry carries `prev`, the sha256 of the entry before it.
- **Keeping a copy.** `node apps/terminal/scripts/profiles-backup.cjs` fetches what's new, adds it to
  `~/.config/neuron/profiles-backup/profiles.jsonl`, and checks every entry and signature in
  the copy, and that each visit is of a character its wallet had signed. With a copy of the
  story beside it (`apps/terminal/scripts/story-backup.cjs`), it also checks that every line of a visit is that
  turn's line in the story. Run it again whenever; it only adds.
- **Limits.** One character in line per wallet, and ten minutes after a visit before the next.
  A change that doesn't send the character in: one a minute per wallet. Six signed profiles in
  ten minutes and 40 in a day from one address on the network, and 300 characters waiting for
  everyone. Each post also counts as two calls against the `/rpc` allowance above. The limits
  are in `apps/terminal/profile/guests.cjs` and `apps/terminal/profile/profiles.cjs`.
- **How many it can take.** A visit is three turns, 10 to 15 seconds on a laptop with turns
  paced 0.8 s apart, and longer at the live story's pace. While characters wait, the story is
  one visit after another and the friends only welcome them.
- **Across a restart.** The driver rebuilds the profiles from the log, and what each wallet
  asked and marked from the questions' and picks' logs. The line, and when each character was
  last in the story, are saved with the story (`TERMINAL_STATE`). A visit a stop cut short
  starts over.
- **Sharing a visit.** After a visit, the story page says what the character said and offers
  "Share it on X", and the reader's own profile page has "Share on X" and "Copy link" under
  the latest visit. The link is `/feed/share/<wallet>/<n>`, where `n` is the turn of any line
  of the visit (without it, the wallet's latest visit). It opens a small page whose head a
  link preview reads (the character, the line it said, and a picture) and which sends a
  person on to the reader's profile. The picture, `/feed/card/<wallet>/<n>.png`, is 1200 by
  630: the mark, the character ("Mia, a shy cat who loves the moon") and its line exactly as
  the model wrote it, or the narrator's line that brought it in if it said nothing
  (`apps/terminal/profile/card.cjs`). A profile keeps its latest 8 visits whole for this, so a picture still
  shows the character that came in after the reader changes it; a link to an older visit
  shows the site's own card. The post X opens with is the reader's to change.
  - The picture is drawn by a second process (`node apps/terminal/profile/card.cjs --draw`), started for the
    first picture and stopped after ten idle minutes, with `@napi-rs/canvas`. If that process
    fails or takes more than 8 seconds it is stopped and the answer is "no picture"; the
    story never waits for it. Pictures are kept in memory (the latest 120).
  - It needs Satoshi, which isn't in the repo: `NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh` puts two
    weights in `packages/model/weights/fonts` (the image does this; `NEURON_FONTS` says where they are).
    Without them, or without the drawing library, shared links show the site's own card. At
    its start the terminal draws one picture to find out and logs "pictures of readers'
    characters: ready" or why not; `/rpc/info` says the same in `guests.pictures`.
  - `SITE_URL` (default `https://neuronnetwork.dev`) is the site the link's page names its
    picture on and sends a person to.
  - The site has to pass `/feed/share/*` and `/feed/card/*` through (`apps/site/deploy/Caddyfile`).
    Deploy the terminal first: a profile only offers the link once the terminal can answer it.
- **Rewards.** Nothing is paid for a visit, a question or a pick, and the site doesn't say
  otherwise. The profile only keeps count.
- **Switching it off.** Unset the variable and deploy: the story page's form goes, the
  homepage's buttons lead to watching the story, the profile page says profiles aren't open,
  characters still in line are dropped, and the log stays where it is.

Tried on one computer with a test wallet in a browser, on a phone-sized and a desktop-sized
screen: a character made and sent in with one signature, changed, sent back in after the wait,
a display name set, a second reader watching it arrive, and the profiles rebuilt after a
restart. Sharing was tried the same way: the link on both pages, the page it opens and its
picture. How X shows the link can only be seen once it is live.

To try it on your machine: `node apps/terminal/server.cjs --model smollm2-360m-instruct --characters`
and `npm run site`, then open `http://localhost:4173/story/` in a browser with a wallet.

## Readers' own terminals

Set `READER_TERMINAL=1` on the service (chat models only) and `https://neuronnetwork.dev/terminal/`
opens: a terminal where a reader talks to the model in a conversation of their own. They type,
and the reply comes back word by word as the chain picks it, with the transactions and the
session under it as links to the explorer. Each browser tab is its own conversation, and a
reload picks it up again. No wallet is needed, except for a model kept for NEURON holders (see
below), which asks the reader to sign in with one. The site has to pass `/feed/chat`
and `/feed/chat/events` through (`apps/site/deploy/Caddyfile`), so deploy the site with it.

- **It's on the story's chain.** Every message and every word of every reply is a transaction
  on the same chain as the story, as public as the story. The page says so above the first
  message and tells readers not to type anything private. The story keeps going beside it, and
  shares the chain's blocks with the readers' replies.
- **Which models are offered.** The page lists the models that are on the team's list and live on
  the chain, each with its name and a line about it, and a reader picks one when they start a
  chat. The chat stays with that model; choosing another starts a new chat. The chain knows a
  model only by its address, so the list is a JSON file that `TERMINAL_CHAT_MODELS` names: a list of
  `{ "id": "smollm2", "model": "smollm2-360m-instruct", "name": "SmolLM2 360M", "line": "Small and quick.", "address": "<model address>", "system": "<optional system message>" }`.
  `id` is what the page sends, `model` is the model's name as `packages/model/scripts/fetch.sh` and
  `neuron-llm convert --hf` know it, and `address` is the model's address on the chain (left out:
  the chain's first model). A model with an address is one added to the lane, and its file is
  read from the node's own copy (`data/models/<address>.nllm`), so the image needs only its
  tokenizer and config beside the weights (the Dockerfile fetches Qwen3-4B-Instruct's, 11 MB). It
  is read in the background once the model is live, about half a minute for a model of 4 GB,
  and offered once it's open; the story doesn't wait for it. The driver opens it only if the
  tokenizer is that model's, and logs a try that fails and tries again five minutes later. To
  add a model: add it to the lane (see "The model lane"), add its tokenizer to the image if it
  isn't there, add its entry to the file and restart the service. Every model on the list gets
  its own three sessions, kept beside
  `reader-sessions.json` as `reader-sessions-<id>.json`. A model on the chain but not on the list
  isn't offered, and one that stops being live is dropped from the page within about ten seconds;
  a chat with it says so. With no file, the chain's first model is the only one, as before.
  The service's list is `apps/terminal/deploy/chat-models.json`, in the image: SmolLM2 for everyone
  and Qwen3-4B-Instruct for NEURON holders. It is used once `TERMINAL_CHAT_MODELS` is set to
  `/app/apps/terminal/deploy/chat-models.json`, and not before. Reading the 4B when the service
  starts took 24 s and up to about 4 GB of memory on a laptop, once per start.
- **A model kept for NEURON holders.** An entry with `"holders": true` answers only wallets that
  hold NEURON (any amount, or a minimum in dollars; see below); the others stay open to
  everyone, with no wallet. The page marks
  it in the list, and choosing it asks the reader to connect a wallet and sign one message,
  which costs nothing and moves no funds. The site has to pass `/feed/holder` through
  (`apps/site/deploy/Caddyfile`), so deploy the site with it.
  - *Signing in.* The page posts the wallet's address to `/feed/holder` and gets back a short
    message that names the wallet, this chain and the time. The wallet signs that text, never a
    transaction, and the page posts both back. The driver checks the signature against the
    wallet, that the message is for this chain and under five minutes old, and that it hasn't
    been used before.
  - *What counts as holding.* One rule, in `apps/terminal/access/holders.cjs`, for every gated model and tool.
    The driver asks Solana for the wallet's token accounts of the mint (`getTokenAccountsByOwner`,
    at `confirmed`) and adds them up. For `GATE_TEST_DAY_HOURS` (24) after a wallet first signs
    in, while `GATE_TEST_DAY` is `on` (the default; `off` turns it off), at least
    `GATE_MIN_NEURON` (1) NEURON is enough. After that, or with the test day off, the tokens
    have to be worth at least `GATE_MIN_USD` ($50) at the price Jupiter's price API gives
    (`HOLDERS_PRICE_URL`, its `price/v3` on `lite-api.jup.ag` unless set). The price is read
    once every `GATE_PRICE_MINUTES` (10) for everyone, not once a wallet, and while it can't be
    read, the last one stands for an hour; with none, nobody is let in under the minimum.
    When a wallet first signed in is kept in `wallets-seen.txt` beside the saved story, so a
    restart doesn't give it a new test day. The record holds the newest 100,000 wallets (`seenMax`), and the file is trimmed to match; a wallet dropped from it would get a new test day. A wallet that falls short is told what it holds and
    what it needs. `HOLDERS_MINT` is the token (NEURON unless set, for trying this out with
    another one). Tokens a wallet has put in a pool or a lock aren't in the wallet, so they
    don't count.
  - *Free or gated.* `GATE_ACCESS_FILE` names a file such as
    `apps/terminal/deploy/gate-access.json`: `{ "models": { "<id>": "free" | "gated" }, "tools": {
    "lend": "gated" } }`. Without `GATE_ACCESS_FILE` the copy in the image
    (`apps/terminal/deploy/gate-access.json`) is used. To switch a model without a release, point
    `GATE_ACCESS_FILE` at a copy on the service's data volume and edit it there: it is read again when it changes, and the next message follows it, with no release and no
    restart. A model the file doesn't name is gated when its entry in the models list has
    `"holders": true`. A file that is wrong when the service starts stops it; one that is wrong
    later is said in the log and the last good one stands. Only models are checked by the
    driver so far: no tool has a wallet to check yet (see "What it doesn't do").
  - *Before pushing `staging`.* Pushing `staging` deploys the terminal by itself, so set the
    settings below on the staging terminal service first: `GATE_PROVIDERS`, `HELIUS_API_KEY`
    and the Solana Tracker addresses. Without them the terminal still starts and serves the
    free models, says in its log (`wallet gate (closed): ...`) what is missing, and keeps every
    gated model closed, since no balance can be read. If the old `HOLDERS_RPC_URL` is set and
    `GATE_PROVIDERS` isn't, that RPC alone is used as before the gate (`polled`: asked when a
    wallet signs in and again while its pass is used, with no watching), and the log says so.
    `HOLDERS_MIN_USD` and `HOLDERS_MIN_USD_FROM` still apply while `GATE_MIN_USD` and
    `GATE_MIN_USD_FROM` aren't set, so staging keeps its amount and start date; the log says
    when an old name is in use. Set the `GATE_` names instead.
  - *Providers.* Wallets are watched through two Solana providers at once, so the gate's
    watching needs two (see the step before). `GATE_PROVIDERS` lists them, such as
    `helius,solanatracker` (one company each, so an outage of one doesn't take out both).
    - Helius uses the existing `HELIUS_API_KEY` (the one the wallet check-up reads) and builds
      its addresses from it. `GATE_HELIUS_RPC_URL` and `GATE_HELIUS_WS_URL` override them.
    - Solana Tracker needs its own free account: set `GATE_SOLANATRACKER_RPC_URL` and
      `GATE_SOLANATRACKER_WS_URL` to the addresses (with its key) from its dashboard. Check the
      free plan's limits on requests and open connections when signing up; one open connection
      watches every wallet. Alchemy is a third choice: `GATE_ALCHEMY_RPC_URL` and
      `GATE_ALCHEMY_WS_URL`.
    - Any other name works the same way: `GATE_<NAME>_RPC_URL` and `GATE_<NAME>_WS_URL`.
    The keys are settings on the service, never in the repository.
  - *Watching balances.* Each provider's websocket tells when a wallet's NEURON token account
    changes, and every balance carries the Solana block it was read at; an older block's never
    replaces a newer one. A wallet that falls below the rule loses gated access at that moment,
    with no timer, and has it again once it buys back in, with nothing for its owner to do.
    After any reconnect each watched wallet is read again from the last block seen, so a change
    made while the connection was down is caught. A connection that stays open but sends no
    block for 30 s is replaced. With neither provider reachable, every wallet that was passing
    keeps its access for as long as that lasts (an unknown balance isn't a low one), and when
    one is back every wallet is read again.
    A subscription that fails is tried again, and a wallet's balance counts as told only once a
    provider confirmed it; a wallet whose NEURON sits in a token account that isn't its
    associated one, or whose subscription wasn't confirmed, is read again by age instead (every
    ten minutes). A wallet nobody holds a pass for is let go.
  - *The pass.* A holder gets a random pass that lasts a day, which the page keeps in the tab and
    sends with every message to that model, the first and each one after. The driver checks it
    every time against the balance the providers last told. Without the providers' word, it
    looks the wallet up again when its last answer from Solana is over ten minutes old. A wallet
    found empty is asked about again after twenty seconds. While Solana can't be asked, a known
    holder's last answer stands and nobody new is let in.
    Passes are kept in memory, so a restart ends them and the page asks the wallet to sign again.
  - *Limits.* Ten sign-ins in ten minutes from one address on the network, five passes a wallet
    (a sixth ends its oldest), and 120 lookups a minute for everyone together (`LIMITS` in
    `apps/terminal/access/holders.cjs`). Each post to `/feed/holder` also counts as five calls against the `/rpc`
    allowance.
  - *Watching it.* `/feed/health` has `holders`: the passes that stand, the lookups sent to
    Solana since the start and how many got no answer, and `feed`: whether each provider is up,
    how long since it told a block, and whether Solana is unknown. The log says when one got
    none, at most once a minute.
  - *What it doesn't do.* The check is the driver's, not the chain's: NEURON is on Solana, and
    Neuron Network can't see balances there. A wallet can hand its tokens to another before the
    providers tell it, so each could hold a pass for a few seconds. Lending a graphics card has
    no wallet yet, so the gate doesn't yet pause a machine, and Terminal models are the only
    thing it gates today. And the answers are as public as
    every other: on the chain, in the explorer, for anyone to read.
  - *Tried* on a laptop (an M4 Pro), on a local chain made by the live service's build, with a
    stand-in for Solana's answers. Qwen3-4B-Instruct was added to the running chain's lane
    and opened on readers' terminals by itself about 30 s after it went live, while the story
    kept writing. A holder's question was answered in 4.6 s and a follow-up in the same
    conversation in 1.4 s; the page in a browser with a test wallet signed in, asked, and was
    turned away for a wallet holding none. After a restart the story was back in about 25 s
    and the 4B open again in about 47 s. How fast it answers on the service hasn't been measured.
- **Sessions are reused.** The driver (`apps/terminal/chat`) keeps three sessions on the chain for
  readers, each holding up to 1,024 positions (22.9 MB, about 160 of the chain's SOL in
  deposits). A conversation borrows one while it's in use and appends each message to it, so
  only the new words are computed. When another reader has taken it, or the conversation has
  filled it, the next message starts the session over from the system message and as many of
  the conversation's latest turns as fit. The page says when older turns were left out.
  The sessions' addresses are kept in `/data/reader-sessions.json`, beside `TERMINAL_STATE`
  (or the file `TERMINAL_READER_SESSIONS` names), so a restart uses the same accounts again.
- **What the model is told.** Every conversation starts from the model family's own system
  message and a request to keep answers short (`SYSTEM` and `SYSTEMS` in `apps/terminal/chat/chats.cjs`, for
  SmolLM2 and Qwen), unless the model's entry gives a `system` of its own. The chat format is the
  model's own, read from its file. Nothing about Neuron Network: a small model repeats such facts
  back wrong, so the page says what it is instead.
- **Limits.** Two replies are written at a time; up to twelve messages wait in line, and the
  page shows how many are ahead. A message is at most 500 characters and a reply at most 192
  word pieces. One conversation sends one message at a time. One address on the network may
  send 40 messages an hour and keep three conversations open (a fourth closes its oldest). A
  message can't contain `<|` or `|>` (which would let it pose as the system or the model), and
  the word list that readers' questions use applies here too. A conversation closes after 30
  minutes without a message, or three hours if a page still shows it. The limits are `LIMITS`
  in `apps/terminal/chat/chats.cjs`. Each request also counts against the `/rpc` allowance above.
- **Across a restart.** Conversations live in memory, so a restart (a deploy) ends them. An
  open page notices, says the conversation has ended, and starts a new one with the reader's
  next message.
- **Measured on a laptop** (an M4 Pro, while other work was running): a first reply of 25 word
  pieces took 5.1 s and 442 transactions, making its session included; the next message, appended,
  26 word pieces in 2.9 s and 394 transactions. With two readers at once beside the story,
  replies of 18 word pieces took about 12 s each.
- **Switching it off.** Unset the variable and deploy: the page says the terminal isn't open,
  and the sessions stay on the chain for the next time.

To try it on your machine: `node apps/terminal/server.cjs --model smollm2-360m-instruct --reader-terminal`
and `npm run site`, then open `http://localhost:4173/terminal/`.

## The story on Solana

Off unless `STORY_PAGES=1`. With it on, the driver posts the record of the story (above) to
Solana about once an hour, through the `neuron_record` program
([programs/neuron_record](../../../programs/neuron_record/README.md)). Each **page** is the
entries the record gained in one clock hour (UTC): which entries, their turns, the record's
fingerprint at the page's last entry, and the lines themselves as text. The program takes a
page only if it follows the last one exactly, and folds every page into one hash that stays in
the record's account on Solana.

- **What goes to Solana.** One line of text per entry: who spoke and the line as readers saw
  it, chapter openings, turns that gave no line, and, where the driver started, the chain, the
  program and the model's name and fingerprint. What the model was asked, a reader's own
  question and wallet address, seeds and transaction ids stay in the record; the page carries
  the record's fingerprint, so a copy of the record can be checked against Solana.
- **When.** A page is cut once its hour is over: when a later entry belongs to a later hour,
  or a minute after the hour ends. The driver looks every minute. An hour with no entries has
  no page. After a stop, the next start carries on from what Solana has, and finishes a page
  that was left half sent.
- **What it costs.** The record's first 160 hours take 5,184 transactions: 32 an hour on
  average and 39 in the busiest hour. That is 0.026 SOL in fees for all of them, about 0.004
  SOL a day (counted from the real record, at Solana's base fee of 0.000005 SOL a transaction).
  On devnet a full hour's page, 37 transactions, took 42 seconds to post.
- **It never holds the story up.** A page that can't be sent is tried again at the next look.
  `/rpc/info` shows the problem (`pages.problem`) until a page gets through.

On devnet it is on since 2026-12-12: the program is deployed, record 1 is started, its
recorder was given 0.5 SOL ([programs/neuron_record](../../../programs/neuron_record/README.md#on-devnet)),
and the service has `STORY_PAGES=1`, `PAGES_RPC_URL` set to Solana's public devnet address
and `PAGES_KEY`. The public address limits how many requests one server may make, and the
chain's checkpoints go through it from the same server. When it says to wait, the driver's
requests are tried again, so pages get through but slowly: on the first day a page took two
to three minutes there. A provider's address in `PAGES_RPC_URL` takes that limit away.

To switch it on:

1. The program has to be on the network the pages go to, and its record started, once, by the
   key that can upgrade the program. That key stays off the server. The recorder is a key of
   its own, which only posts pages and pays their fees:

   ```bash
   solana-keygen new --no-bip39-passphrase -o ~/.config/neuron/story-recorder.json
   node apps/terminal/story/pages.cjs init --rpc <Solana RPC URL> --admin <the upgrade authority's keypair> \
     --recorder $(solana-keygen pubkey ~/.config/neuron/story-recorder.json)
   ```

2. Give the recorder some SOL for fees (1 SOL is more than 200 days at the live rate).
3. Set on the service: `STORY_PAGES=1`, `PAGES_RPC_URL` (it can hold a provider's key; only
   its host is ever logged) and `PAGES_KEY` (the recorder's key, the JSON array in the file).
   `PAGES_KEYPAIR` names a file instead. Optional: `PAGES_ID` (the story's number, 1),
   `PAGES_PROGRAM` (the program's address), `PAGES_PRIORITY` (a priority fee, in
   micro-lamports per compute unit), `TERMINAL_PAGES` (the log's file, `/data/pages.jsonl`).

The first start posts everything the record holds, oldest hour first, six pages at a time. A
page posted late says when its entries were written (`from_ts`, `to_ts`); the time Solana
gives it is when it was posted.

- `GET /feed/pages` is the log of posted pages, one JSON line each: the page's number, its
  hour, entries, turns, lines and bytes, the hashes, and every transaction that carried it. The
  site has to pass `/feed/pages` through (`apps/site/deploy/Caddyfile`).
- `/rpc/info` gives `pages`: the program, the record's account, how many pages this run has
  posted and the last of them.
- **Checking it from outside.** `node apps/terminal/scripts/pages-check.cjs --rpc <Solana RPC URL>` reads every
  page back from Solana's own history and works out the hashes again; they must end on the
  fingerprint in the record's account. With `--record <a copy of the record>` every page must
  also be exactly what that copy gives; `--print` prints the story. It needs a node that
  still has the record's transactions. From one that has lost the early ones it says so and
  checks the pages it can read; with `--record` it then checks the account without any
  history (the copy, cut into pages the driver's way, must give the account's fingerprint),
  and without it it stops with exit code 2.
- **What it proves.** The text was on Solana by the time of its transactions and hasn't
  changed since. It is still our server's account of what the chain computed, as the record
  is. On a test network the history isn't kept the way the main network's is.
- **To stop.** Unset `STORY_PAGES` and deploy. The pages already on Solana stay.

## The model lane

The service has the lane: the live chain took it on at block 4,047,724 on 2026-12-18, with
`MODEL_LANE=1`, `LANE_AUTHORITY` and `LANE_MAX_POSITIONS=32768`, after a backup of its volume, and
Qwen3-4B-Instruct-2507 joined it at block 4,050,115. `LANE_FROM_SLOT` isn't needed there, so it
stays unset. What follows is how a chain takes it on. **Don't set `MODEL_LANE` on a chain to try
it out, it can't be undone.** With `MODEL_LANE=1` (or `--lane`) the kept chain itself takes the model lane on
from the block `LANE_FROM_SLOT` names (its next block when unset), and has it for good: same genesis, same registration on Solana, all its history. The story and readers'
terminals become lane conversations (`packages/lane-client/lane.cjs`;
[packages/model/README.md](../../../packages/model/README.md#agent-terminal)), and the story starts a new chapter. Unset
later, the story goes back to the one-step path on the same chain.

Decided on 2026-12-20, for the test network only (decisions 3 and 4 in
[docs/model-lane.md](../../../docs/model-lane.md)): SmolLM2-360M-Instruct stays the story's model,
beside Qwen3-4B for NEURON holders, the node stays on the service's processor with no rented server, and it writes every answer itself, so the
site never waits on a lending machine. Lending machines in `LANE_OPERATORS` share the work, and the
node reads each of their answers again before a block holds it.

Before that day:

- Take a backup of the volume (`/data`) and try restoring it once.
- Set `LANE_FROM_SLOT` to a block after the chain's tip, far enough ahead for operators to have
  their nodes ready (`getSlot` on `/rpc` gives the tip, and a day is about 216,000 blocks at 400 ms).
  It is read once, and the service waits for that block before it starts the story.
- Tell operators on the Operators page, which says they need a neuron-node started with
  `--accept-upgrades`.
- Set `LANE_AUTHORITY` to the address of the key that will add models. It is read only when the lane
  starts, and without it no model can ever be added. Keep the key itself off the service.
- Decide `LANE_MAX_POSITIONS`, read only then too: how many words, read plus written, one block's
  answers may hold. No model with a longer context than this can ever be added. Unset it is 4,096,
  room for the story's model twice over. The longest context a later model should have is the least to
  set here (32,768 for one that holds 32,768 words). A higher number also lets one block hold more
  work, which every operator runs again. The service refuses to start with anything but a whole number
  up to 1,048,576.
- Operators need a neuron-node from 2026-12-17 or later, started with `--accept-upgrades`. An older
  one stops at the first block with the lane and reports that it differs.
- A neuron-node from before can't open the data dir afterwards, so going back to an older deploy
  needs a backup of the volume from before the change.

The node then needs the memory to hold the model twice over (its accounts and the engine's copy),
and the engine's work is part of every block. What happens to the live story is decision 3 in
[docs/model-lane.md](../../../docs/model-lane.md), and where such a node runs is decision 4.

At each start the log says what the chain's rules are (`model lane: since block …`), and that
`LANE_AUTHORITY` or `LANE_MAX_POSITIONS` does nothing when the chain has other ones already.

### Adding a model

From the computer that holds the key `LANE_AUTHORITY` names, with a neuron-node built there. Nothing
is run on the service and the key never goes there.

```bash
neuron-node model announce model.nllm --from-slot S --authority key.json --rpc https://neuronnetwork.dev/rpc
neuron-node model upload model.nllm --authority key.json --to https://neuronnetwork.dev
```

- `announce` goes through `/rpc`. The driver passes a transaction on only if that key alone signed it
  and it does nothing but announce a model or take an announcement back (`apps/terminal/models/models.cjs`). Handing
  the key's right to another key isn't passed on.
- The story's payer keeps the key in SOL for this: 1 SOL whenever it holds under 0.1 at a start.
- `upload` goes through `/sync/upload/<address>`, with or without `OPERATORS`. The node checks the
  key's signature on each piece before it reads it. A piece counts as five calls against the `/rpc`
  allowance. Run the command again if it is cut off: it goes on from there.
- The volume needs room for the file and 2 GiB more. The node refuses it otherwise and says how much
  there is. The model then stays in the node's memory, like the story's.
- Leave operators time between the announcement and slot S: their nodes download the file before it.

### Answers written on other machines

With the lane on the service and `LANE_OPERATORS` set to the keys of operators' machines
(addresses, with commas or spaces between them), the node gives requests on the lane to those
machines, which write the answers on their own cards
([apps/chain/README.md](../../chain/README.md#answers-written-on-other-machines),
[docs/outside-cards.md](../../../docs/outside-cards.md)). On such a machine, with a neuron-node built
there (`--features gpu` to write on its graphics cards):

```bash
neuron-node write --for https://neuronnetwork.dev --data-dir D
```

- The first start makes the machine's key and prints it. With `LANE_INVITE_KEY` set to the address
  of a key only for this (not one that takes work), the team lets it in from its own computer, with
  no restart, and takes a machine out the same way:

  ```bash
  neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --add ADDRESS
  neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --remove ADDRESS
  ```

  Each prints the list as it is now. A machine taken out gets no more work and what it held goes
  straight back in the queue. The node keeps the list in `lane-invited.json` in its data dir, so
  it survives a restart. `LANE_OPERATORS` only gives the first list, the first time the node
  starts: after that the node's own list is the one used, and the Operators page shows it. Without
  `LANE_INVITE_KEY`, a new key means adding it to `LANE_OPERATORS` on a node that has no list yet.
  Until a machine is listed it is told so, asks to join once, and asks for work again every half
  minute. The request is a call its own key signs (`/sync/work/join`) and holds nothing but the
  machine's address, so it lets nobody in. The node keeps the requests in `lane-requests.json`
  (one for each key, at most 200, each for 14 days), and the driver lets one address send five an
  hour. The team lists them, oldest first, with:

  ```bash
  neuron-node invite --to https://neuronnetwork.dev --key INVITE_KEY.json --requests
  ```

  Letting a machine in takes its request off. Anyone can enter an address on the Operators page
  and be told whether it is waiting, let in or not known (`/feed/operators/status?key=ADDRESS`).
- `LANE_GATE_KEY_FILE` is a keypair file kept outside the repository (in `~/.config/neuron/`). On a service with no place for the file, such as Railway, put the same JSON in `LANE_GATE_KEY` instead, never both. The node's `[lane.outside] gate_key` is its address. With it the service tells the node every `LANE_GATE_SECONDS` (30, from 1 to 120) which wallets linked to operators' machines pass the wallet gate for lending (`lend` in `GATE_ACCESS_FILE`), and the node pauses and lets in machines by that (`apps/terminal/operators/lending.cjs`). It needs the wallet gate set up, as above. The key takes no work and changes no list. Without it, no linked machine gets work, so a node that has a `gate_key` and no driver telling it pauses every linked machine. `/feed/operators/link?wallet=&machine=` gives the words a wallet signs to link a machine, and `/feed/operators/mine?wallet=` the machines linked to a wallet with their status. `/sync/work/link` is passed on like the other calls of a machine, and `/sync/work/gate` never is.
- The machine gets the chain's genesis files and models from `/sync`, so `OPERATORS=1` has to be set
  too, and the list of models from `/rpc`. Its calls go to `/sync/work/take`, `/sync/work/words`,
  `/sync/work/answers` and `/sync/work/checked` (and `/sync/work/invite`, `/sync/work/requests` for the list's key and `/sync/work/join` for a machine asking to join), which the driver passes on to the node as they are (`apps/terminal/operators/work.cjs`). The
  site passes everything under `/sync` through already.
- Before it offers a model, the machine fetches the card check's right answers for it from
  `GET /sync/check/<model>`, which the driver passes on with the other downloads. The node works
  them out on the service's processor the first time a machine asks for a model, which for a big
  model takes minutes, and keeps them in `checks/` in its data dir from then on.
- The node takes a call only from a listed key, and only when that key signed it. It reads every
  answer again on the service's processor before a block holds it, so a wrong answer never reaches
  a block. It counts against its key, which gets no more work after the third.
- Each call counts as one against the `/rpc` allowance. A machine that is writing sends its words
  four times a second, and a call turned down for coming too fast is made again.
- Who gets which work: the live story stays on the node's own cards, since the driver names its
  story key in `[lane.outside] keep_owners`. Readers' chats are written under a key of their own
  (`keys/chats.json` beside the chain, funded by the story key, with a post-quantum key where the
  chain has them), so the node can tell them apart, and they go first to a machine that hosts
  their model. The node writes one itself only when no such machine has taken it within
  `follow_ms` (2 seconds), or the one that took it runs late. Reading answers again also goes to
  the machines first, and the node reads one itself after `check_wait_ms` (10 seconds). Readers'
  sessions kept from a run before this, which the story key owns, are let go once and new ones
  are made.
- `LANE_WRITE_HERE=0` leaves every answer to those machines: the node writes none itself and only
  reads them again. The story then waits whenever none of them is running. Unset, the node writes
  beside them, the story's model included. The service refuses to start with it when
  neither `LANE_OPERATORS` nor `LANE_INVITE_KEY` is set.
- What each key has done (answers written, late, wrong) is in `lane-operators.json` in the node's
  data dir. Nothing is paid for it. How many graphics cards each machine says it writes on, and their
  memory when it says, is in `lane-cards.json` beside it, for the Operators page only.
- To stop: unset `LANE_OPERATORS` and deploy. The machines are told the node gives no work and
  stop, and the node writes every answer itself again.

Tried on one computer on 2026-12-18 with the story's model: a driver started with `--lane`,
`--operators`, one key in `LANE_OPERATORS` and `LANE_WRITE_HERE=0`, and `neuron-node write` on the
processor beside it. The story's 87 answers were all written by that process and read again by the
node, the story waited while the process was stopped and went on when it came back, and
`neuron-node replay` of the chain agreed with every answer. Not tried: two computers, a graphics
card through the driver, or the service itself.

### Private chats

A reader can turn on Private on their terminal. Their message is then never written on the chain:
two operators' machines from a list the team keeps write the answer, the reader gets it back with
a receipt, and nobody else is sent it ([apps/terminal/private](../../apps/terminal/private/README.md)).
Off unless `PRIVATE_CHATS=1`, and it needs readers' terminals, the lane and operators' machines
(`READER_TERMINAL=1`, `MODEL_LANE=1`, and `LANE_OPERATORS` or `LANE_INVITE_KEY`): the service
refuses to start with it otherwise.

- `PRIVATE_MACHINES` is a file the team keeps, `{ "machines": ["ADDRESS", ...] }`, with the keys
  of the machines approved to answer private messages. The file is read again when it changes, so a key added or taken off counts from the next
  message, with no restart. A file that can't be read closes private messages until it is fixed,
  and the log says why.
- A message goes to two approved machines that asked for work in the last minute holding the
  model, picked at random. Each gets the same question with the same seed, over the calls it
  already makes to `/sync/work`: the driver answers its next take with the question instead of
  passing it on, holds its takes while it writes, drops its words, and keeps its answer. None of
  them reaches the node. The two answers have to be the same, to the byte, or the reader gets an
  error. A machine has 30 seconds to ask for work and 90 more to answer.
- The answer goes back only in the answer to the reader's request. The question and the answer
  travel in request bodies, never in an address, and nothing in the driver logs or keeps them.
  What the machines do with them is their operators' word: nothing checks yet that a machine
  runs software that keeps nothing.
- Each answer's receipt (its salted fingerprint, the model and the two machines) is kept in
  `PRIVATE_RECEIPTS`, a log that only grows, beside the story (`private-receipts.jsonl`). The salt
  is given only to the reader. Anyone they show the salt, the message and the answer to can check
  them against the receipt with `POST /feed/private/check`. The receipt isn't on the chain yet.
- A reader may send 20 private messages an hour, and four are answered at once, everyone's.
  Models kept for holders aren't offered privately.
- The site has to pass `/feed/private`, `/feed/private/check` and `/feed/private/receipt`
  through (`deploy/site/Caddyfile`), so deploy the site with it.

Tried only in the tests, with machines that answer as `neuron-node write` does. Not tried with
`neuron-node write` itself, or on the service.

## Operators

Set `OPERATORS=1` on the service and anyone can run a copy of the chain that follows this one
(`neuron-node follow --from https://neuronnetwork.dev --chain-id 1`, see
[apps/chain/README.md](../../chain/README.md#following-a-chain)). An operator's node downloads the
chain's files, runs every block again on their computer, and signs a report of the block it has
reached every ten minutes. `https://neuronnetwork.dev/operators/` lists the operators. It
needs `--keep-chain`, and the site has to pass `/sync`, `/feed/operators` and
`/feed/operators/list` through (`apps/site/deploy/Caddyfile`), so deploy the site with it.

- **What an operator downloads.** The driver passes `GET /sync` and the routes under it to the
  node, and nothing else: the genesis file, the programs and the model it names, a model's card
  check answers, a snapshot, and the blocks after a slot (`apps/chain/node/src/sync.rs`). A request for blocks counts as one
  call against the `/rpc` allowance above. A model or a snapshot counts as twenty, and four of
  those run at a time for everyone.
- **What an operator sends.** `POST /feed/operators` with `{message, signature}`: the report as
  text and the operator's ed25519 signature of it in base64. The report names the chain (its
  genesis blockhash), the operator's key, the block their node reached with that block's blockhash
  and state root, where it started and how many blocks it has run again, the newest checkpoint
  on Solana that matched its copy, and the block that differed if one did. On a chain with the
  model lane it also says how many answers the node saw and how many it ran again (version 3,
  and version 2 before it, are still read). A node whose machine lacks the memory for a model
  takes that model's answers as recorded and sends version 4. It counts those answers apart
  (`answers.taken`), so the share of answers it checked is of the models it runs, and names the
  models it takes as recorded now (`answers.recorded`, at most 16 addresses, each once). The list
  keeps both, and the Operators page shows the models by name from `/feed/models` ("takes Qwen3
  4B answers as recorded"), or by a shortened address when the name isn't known. The rules for each version are in
  [the rollup README](../../chain/README.md) under following a chain.
- **Who checks it.** The driver (`apps/terminal/operators/operators.cjs`): the signature against the key in the
  report, the chain, that the report is under ten minutes old, and that its block isn't past
  ours. It then compares the report's blockhash and state root with the node's own block at
  that slot and writes down `agrees`: true, false, or null when the node no longer holds the
  block.
- **What a report doesn't prove.** That the blocks were run again. A block's blockhash and
  state root are public as soon as the block is, so an operator that copied them would send the
  same report. The page says so. A report that differs can't be copied from here, but it can
  be made up: a key can say a block differs when it doesn't, or send a block that isn't ours.
  Nothing here can check either, so the page marks a result that differs as not confirmed.
- **The log.** Every report is added to `/data/operators.jsonl`, beside `TERMINAL_STATE` (or
  the file `TERMINAL_OPERATORS` names), and counts only once it's written there. Anyone can
  read it at `https://neuronnetwork.dev/feed/operators`. An entry holds the key, the slot,
  `agrees`, the `message` and the `signature`, which is enough by itself to check that the key
  signed that report. Like the other logs, every entry carries `prev`, the sha256 of the entry
  before it.
- **The list.** A new key is listed once three of its reports have matched our blocks, the
  first and last at least 15 minutes apart (about 20 minutes after an operator's node catches
  up). Until then its reports are in the log and nowhere else, and they aren't in the counts.
  `GET /feed/operators/list` gives one row for each listed key: when it first and last
  reported, the block it reached, how many blocks it has run again, `agrees`, the block it
  says differs, and the checkpoint on Solana it matched. An operator counts as reporting now if
  their last report is under 30 minutes old. The list holds 500 rows, the ones reporting now
  first.
- **The odd one out.** When a listed operator says a block differs, the other listed operators
  weigh it. One whose reports matched ours past that block ran it and got our result. If none of
  them says the same block differs and at least one got ours, the operator is the odd one out
  for that block, and its row says so. After three such blocks it is taken off the list
  (`TERMINAL_OPERATORS_ODD_AFTER` sets the number). If another listed operator says the same
  block differs, nobody is marked and the rows show a disagreement to look into. If no other
  listed operator reported the block, the result stays not confirmed. Only listed operators
  count here, so new keys can't mark an operator or shield one. Reports still never stop or
  change a block.
- **Limits.** One report per key every four minutes, except the first report of a block that
  differs. One address on the network may bring five new keys in 24 hours, and 5,000 keys are
  remembered. All keys together get 1,200 reports an hour (a listed operator's first report of a
  block that differs gets through anyway). A report is at most 4,096 characters, and the log
  takes none once it reaches 1 GiB (`TERMINAL_OPERATORS_MAX_MB`). Each post also counts as five calls
  against the `/rpc` allowance. The limits are in `apps/terminal/operators/operators.cjs`.
- **What it costs us.** Each new operator downloads the model once (366 MB) and a snapshot
  (115 MB on the live chain on 2026-12-16), then every block the chain makes. The live chain writes roughly 13 GB of
  blocks a day before compression. In a local trial 30 MB of blocks compressed to 3.6 MB, so
  expect something like 1.5 GB a day leaving the service for each operator. That hasn't been
  measured on the live chain.
- **A new chain.** When the driver starts a new chain, the list starts empty. Reports about
  the old chain stay in the log.
- **Switching it off.** Unset the variable and deploy: `/sync` answers 404, so operators' nodes wait
  and try again; the page says reports aren't being collected; the log stays where it is.

Nothing is paid for running a node, and the page says so.

To try it on your machine: `node apps/terminal/server.cjs --model smollm2-360m-instruct --keep-chain
--operators`, then `npm run chain:follow -- --from http://127.0.0.1:4174` in another terminal
and `npm run site`, and open `http://localhost:4173/operators/`.

## Reporting to Solana (settlement)

With these service variables the node posts a checkpoint of the chain (slot, blockhash, state
root) to the `neuron_settlement` program on Solana about once a minute (every 150 blocks):

- `SETTLEMENT_RPC_URL`: the Solana RPC, e.g. `https://api.devnet.solana.com`. It stays in the
  environment (the node reads it there), so an API key in it is never written to the volume.
- `SETTLEMENT_SEQUENCER_KEY`: the sequencer's keypair (the JSON array). It signs and pays for
  each checkpoint, about 5,000 lamports, so it needs a little SOL. It's written outside the
  volume at each start.
- `SETTLEMENT_CHAIN_ID` (default 1) and `SETTLEMENT_EVERY_BLOCKS` (default 150). The command on
  `https://neuronnetwork.dev/operators/` gives operators the chain id (`--chain-id 1`, in
  `apps/site/operators/index.html`): when the chain is registered under another, change it there too,
  or operators' nodes stop at their first look at Solana.

The chain is registered once, from your machine, with the settlement program's admin key (its
upgrade authority), which never goes on the server. Until then the node logs `not initialized`
and waits. Take the genesis values from `https://neuronnetwork.dev/rpc/info` (`genesis.blockhash`,
`genesis.stateRoot`), write a config with the same `[settlement]` section (`data_dir` is unused),
and run:

```bash
apps/chain/target/release/neuron-node init-settlement --config settle.toml \
  --admin ~/.config/neuron/devnet-deployer.json \
  --genesis-blockhash <genesis.blockhash> --genesis-state-root <genesis.stateRoot>
```

where `settle.toml` is:

```toml
data_dir = "unused"

[settlement]
solana_rpc_url = "https://api.devnet.solana.com"
chain_id = 1
sequencer_keypair = "/path/to/terminal-sequencer.json"
```

The node then logs `settlement: synced` and each checkpoint it posts. A checkpoint is the
sequencer's claim: anyone can follow the chain's history on Solana, but until fraud proofs exist
nobody can challenge one (see `programs/neuron_settlement`).
