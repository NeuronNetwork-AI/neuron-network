# The model lane

The model lane is how Neuron Network serves open models to Solana apps and agents. One transaction asks a model a question and puts down a fee, a node's engine writes the whole answer on processor cores or graphics cards, and a later block records it, where anyone can check it and any Solana program can act on it. The live chain has had the lane since block 4,047,724 (2026-12-18).

Status: written 2026-12-15. Milestones 1 to 4 and the first half of 5 are built (see Milestones).

## In plain words

On the Step path, a model on Neuron Network writes its reply through thousands of ordinary transactions. Each word Qwen3-4B writes takes 40 of them, and a full block holds 16, so the chain spends much of its time on the bookkeeping around the maths.

The model lane is a second way to use a model. An agent sends one transaction that asks a model something and puts down a fee. The node's own engine then writes the whole reply in one go: it reads the question in one pass, uses every processor core or a GPU, and serves many agents at the same time. The reply is recorded in a later block, where anyone can read it and any program can act on it. The maths uses whole numbers, so anyone who runs the same request again gets the same reply, bit for bit. That is what keeps a reply checkable.

What stays the same:

- Everything Solana-shaped: transactions, signatures, accounts, programs, wallets and RPC. Solana programs run unchanged.
- The model on Solana's main network. It runs under Solana's own rules, untouched.
- Models are placed in the chain's first block and locked, so nobody can swap them.
- The maths, and therefore the replies: a reply through the lane is the same as the one the step-by-step path writes.

What changes:

- It started as a rule for a new chain. Since 2026-12-17 a running chain can take it on from a set block ([below](#starting-the-lane-on-a-running-chain)).
- The model's working memory of a conversation leaves the chain's state. The chain keeps the words, and any node can rebuild the memory from them.
- Checking a reply means running the model again, which for big models takes a GPU.

What it gives: faster words for each reader, much faster reading of long questions, and many readers served at once. The milestones below give the measured numbers.

## Why the Step path is slow

Measured with Qwen3-4B-Instruct-2507 on a local chain, on an M4 Pro laptop ([apps/chain/README.md](../apps/chain/README.md), "Wide models"):

| | Step path |
|---|---|
| Transactions per word written | 40: one per layer (36), and 4 for the classifier |
| Transactions per word of the question | 36 |
| Transactions in a full block | 16 (a block allows 48M compute units, and a one-layer transaction uses about 1.7M) |
| Words a second | 2.7 at the start of a text, 1.7 near the end of its context |
| A 1,827-word question with a 12-word reply | 66,216 transactions in 760 seconds |

Where the time goes. SmolLM2-1.7B is the model measured in most detail:

- The same engine outside the chain (the model tool) writes about 11 words a second. On the chain it writes 5.7 to 6.0. So roughly half the time is the chain's own work around each transaction.
- In a block, the model's matrix products were 43% of the time. Hashing the conversation's memory for the state root was 25%.
- The engine does each word's maths on one processor core, one request at a time. Qwen3-4B reads its 4.04 GB of weights 2.7 times a second, about 11 GB/s. The laptop's memory can move roughly 273 GB/s.
- The conversation's memory lives in accounts: 98 KB per word for SmolLM2-1.7B (57 KB for Qwen3-1.7B). A full conversation of 2,048 words holds about 200 MB of chain state.

So the words are held back by three chain rules and one engine limit:

1. A word is cut into many transactions to fit the compute limits.
2. A question is read one word at a time.
3. The working memory is chain state, hashed every block.
4. The engine uses one core and serves one request at a time.

The lane removes 1 to 3 and makes room to fix 4.

## How a request goes

```mermaid
sequenceDiagram
  participant A as Agent
  participant N as Block N
  participant E as Node's engine
  participant M as Block N+k
  A->>N: Ask (the question, a fee)
  N->>E: the request is waiting
  E-->>A: words as they are written (before they are on chain)
  E->>M: the finished reply
  M-->>A: the reply is on chain, the fee charged and the rest refunded
```

1. **Ask.** The agent's transaction lands in block N. The lane program checks it, holds the fee and marks the conversation as waiting.
2. **Run.** Once block N is committed, the engine picks up the request and writes the reply away from the block loop, batched with other requests.
3. **Answer.** The first block the node makes after the reply is finished records it. Applying it appends the reply to the conversation, charges the fee and refunds the rest. From then on the reply is covered by the state root.
4. **Check.** Anyone who replays the chain runs the request again and compares.

The block loop never waits for the engine. Blocks keep being made whether or not a reply is ready.

## Accounts

**Conversation**, owned by the lane program, at an address derived from `[owner, id]`:

| Field | What it holds |
|---|---|
| magic, version | `NLC1` |
| model | the address of a model the chain has: one placed at genesis, or added since |
| owner | who may add words, ask, rewind and close: a wallet, or a program's PDA |
| status | idle or waiting |
| request | while waiting: the slot of the Ask, `max_new` and the fee held |
| sampling | `temp_q16`, `min_p_q16`, `repeat_q16` and `repeat_window`, as sessions have |
| rng | the xorshift64* state, seeded at Open and advanced once per sampled token, as in a session |
| capacity, n_tokens | capacity is at most the model's context |
| last fingerprint | the work fingerprint of the last answer (see below) |
| tokens | u32 each |
| level | one byte at offset 116: 0 when none was given, 1 for level 0, 2 for level 1. A conversation made before levels has zeros there, so it is byte for byte as it was |

The rent deposit is sized for the capacity at Open and returned at Close. There are no cache parts, and no key/value cache in state.

## The lane program

It's built into the node at a fixed address, as Solana's System program is, not deployed as an sBPF program. It checks requests and moves fees. Built into the node, it can't be redeployed. Solana programs reach it by CPI, the same way they reach the System program. A program can ask a question and act on the answer in a later transaction, as the guarded vault acts on the Spend judge's answer.

| Instruction | Who may call it | What it does |
|---|---|---|
| Open `{id, model, capacity, sampling, seed}` | anyone, who becomes the owner | creates the conversation; the owner pays the rent |
| Add `{tokens}` | the owner, while idle | appends words. A long question takes several Adds, since a transaction holds 64 KiB |
| Ask `{max_new, max_fee}` | the owner, while idle | holds the fee (read price × the words added since the last answer, plus write price × `max_new`), and sets the status to waiting |
| Cancel | the owner, while waiting | moves the held fee back to the conversation's balance and sets the status back to idle |
| Rewind `{n_tokens}` | the owner, while idle | keeps the first `n_tokens` words, as a session's Rewind does |
| Withdraw `{lamports}` | the owner | takes lamports from the conversation's balance (never its rent or a fee held) |
| Close | the owner | returns the rent, the balance and any held fee |

For a short question, Add and Ask go in one transaction.

### Answer levels

Built on 2026-12-21, and off on the live chain. Open may end with one more byte, the level, with a fifth account: the levels account, at the address of the seed `levels` under the lane program. That account exists from a slot a chain sets in advance (or from genesis on a new chain). Before it, an Open with a level byte fails as a wrong length always did, with the same compute units, so every block already made replays to the same hashes.

From the slot on, a conversation opened without a level is level 1. Level 1 answers are read again by another operator's machine when there is one, and by the node's own card when there is not. Level 0 answers are read again when the secret share that chooses which answers get a second look picks them, as before. The level is chosen by the app's builder. The node's side is in [Checking answers](checking-answers.md).

Three more are for the key that may add models, the `authority` in the lane's rules:

| Instruction | Who may call it | What it does |
|---|---|---|
| Announce `{sha256, length, read_price, write_price, from_slot}` | the authority | says which model is coming and from which slot |
| Retract | the authority, before the model is live | takes an announcement back |
| SetAuthority `{new or none}` | the authority, and the new key | hands the authority over, or gives it up for good |

A lane made before these three existed has rules without a place for an authority. There they are unknown instructions and fail as such, so its blocks replay to the same hashes.

## Adding a model

Built on 2026-12-17. Before it, a new model meant a new chain.

The weights of a model are gigabytes, so they can't go through transactions (64 KiB each). What has to be agreed on is which bytes they are, and a hash settles that. So a model comes in two parts: a signed announcement on chain with its hash, and the file itself, which each node gets and checks on its own. The block that adds it puts the model's weights in the chain's state as 10 MiB accounts, and the state root covers every one of them. Nobody is asked to trust the file: a node with other bytes has another hash and can't go on.

- **The block loop never waits.** A node prepares the file (checks it, cuts it into 10 MiB accounts and hashes each one) beside the block loop. The model goes live in the first block at or after its slot whose maker has it ready.
- **The address comes from the hash,** and so do the addresses of the weights' accounts. The accounts belong to the model's own address, which no program or key can sign for, and a transaction that names one as writable is refused. So a live model can't be changed by anyone, the authority included.
- **The block says so.** A block record gets a third list, `added`, applied before the expiries and answers. It is part of `laneRoot`.
- **The key stays home.** Whoever holds the authority's key announces the model, from any computer. The file goes over the chain's public address, with each piece signed by that key, or [without the key](#sending-a-file-without-the-key) from any machine that has the file. The node that makes the blocks never holds the key.
- **Snapshots and followers.** A snapshot names the added models and leaves out their weights, which are in the files. A following node gets the files from the node it follows and checks them against the hashes in its own state.
- **A node keeps only the models it runs.** The weights' accounts never change, so a node keeps the hash of each one (32 bytes for 10 MiB), not its bytes, and reads the bytes from the file when a transaction reads one. The state root is the one it always was, so every block made before this change replays to the same hashes, with no upgrade slot. A node runs every added model unless it is given a list (`--models`, or `models` under `[lane]`). It keeps the file of each model on the list and runs its answers again. For any other it keeps only the model's outline, `models/<address>.leaves`: the file's length, hash and shape, and the hash of each 10 MiB piece. A follower gets the outline from the node it follows, and the state root of the block that adds the model, or of the snapshot it starts from, shows whether it is right. It takes that model's answers as recorded, as `--trust-answers` does for all of them, and its report names the model under `answers.recorded`. If a transaction reads a piece of the weights, the follower gets that piece from the node it follows, checks it against its hash and keeps it, so a replay needs nobody. The node that makes the blocks can run without a big model too: its own cards never write or read that model's answers, and operators' machines do. A level 1 answer goes to another owner's machine and waits for one, however long. One a machine doubts is written again by another machine, and neither machine is counted wrong, since no card of this node can settle it.
- **Who may do it.** One key to start with. It can be handed to a shared key or to a program later, or given up.

### The slot a model goes live from

`neuron-node model announce` picks the slot by itself, far enough ahead for everyone who follows the chain to download the file first. `--from-slot` still sets one by hand and is then used as given.

- **How long ahead.** Twice the time the file takes to download at 10 MB/s, and never under an hour. Up to about 18 GB that is the hour. A 33 GB file gets 1 h 50 min, and the largest file the chain takes (64 GiB) about 3 h 50 min.
- **How many slots that is.** The command asks the chain's RPC for its newest slot and for the times of its last 1,000 blocks, at up to 11 points spread over them (`getSlot`, `getFirstAvailableBlock`, `getBlockTime`). It takes the fastest pace among those stretches that lasted at least 10 seconds, so a stop in the chain or a quiet spell doesn't make the slot come sooner than it should. The slot is the newest one plus that time at that pace, rounded up.
- **What it prints first.** The slot and about when that is in UTC, worked out from the newest block's time, with the time ahead and the pace: `goes live   from slot 10000, about 2027-01-01 13:00 UTC: 1 h 00 min from now at 2.50 slots a second`. If the chain then goes faster than it did, the slot comes sooner.
- **When it can't tell.** If the chain can't be asked, or its blocks don't span 10 seconds, it sends nothing and says why, and asks for `--from-slot`.
- **A file the chain's rules refuse at the slot.** For a file that needs the rules for [bigger models](#bigger-models), the command asks the chain when it takes them (`biggerModelsFrom` in `getLaneModels`). If that is after the slot, or never, it says so before it sends anything, with the slot the model can go live from at the earliest. It still announces the model, which waits, as the node that makes the blocks does with it. A node too old to give `biggerModelsFrom` is named as not saying.
- **A key in the RPC address.** An address that carries a key, as a provider's does, is left out of what the command prints.

Not part of this: new model types, which need a new neuron-node before the slot a model of that type goes live; changing a live model's prices; and removing a model, since old conversations and replay need it. Each added model puts 32 bytes in every node's memory for each 10 MiB of its weights, and only a node that runs it keeps its file.

How a node handles a file, in the code ([`added.rs`](../apps/chain/sequencer/src/added.rs), [`models.rs`](../apps/chain/node/src/models.rs)):

- `inspect` checks a file as a model: it parses, its length is exact and its vocabulary is well formed. It reads the file under the rules for bigger models ([below](#bigger-models)), and `Prepared` notes which rules the file needs.
- `Prepared` is a file, checked, with the leaf of each account its weights take: what the block that adds the model puts in the state. The bytes stay in the file. `Prepared::from_hashed_blob` is for a file whose SHA-256 was worked out already. The whole file's hash comes first, because the accounts' addresses follow from it.
- `apply` is what adding a prepared file in a block does to the model's record: the record once live and the model's terms, or why it doesn't apply.
- `neuron-node model show`, `place`, `announce` and `upload` map the file instead of reading it into memory, so the machine that sends a 33 GB file doesn't need 33 GB of memory for it. The file is only read. If it changes while it is sent, it has another hash, and the node that gets it refuses it.
- `needs_bigger_models` says whether a file needs the rules for bigger models, from its header alone. [`announce.rs`](../apps/chain/node/src/announce.rs) picks the slot and words the warning for a file the chain's rules refuse there.
- `Facts` ([`facts.rs`](../apps/chain/node/src/facts.rs)) is what `model show --json` prints and `model announce --facts` reads back and checks. `announce` makes its announcement from the facts whether they came from the file or from a facts file, so the two can't differ.
- `Upcoming::due` gives the models the next block can add: the rollup holds their file, their slot has come, and the chain's rules at that slot take the file. It logs once when a model's slot has come without its file, and once when the file is ready but needs the rules for bigger models before they start.

### Announcing from the facts

Built on 2027-01-01. The computer with the key needn't have the file, nor read 33 GB to hash it. On a machine that has the file, `neuron-node model show --json model.nllm > facts.json` writes the file's facts. They are small and public. On the computer with the key, `neuron-node model announce --facts facts.json --authority key.json --rpc URL` announces the model from them, with the same `--from-slot`, `--read-price` and `--write-price` as from the file. Then the file is [sent without the key](#sending-a-file-without-the-key) from the machine that has it.

Qwen3-8B's facts:

```json
{
  "address": "EcDjBcLHfDrpoLksrCw9WVkiRVjPRJ6yDKaaKtU8PqT2",
  "sha256": "a563f2c8e1874825625351b897b5f4bc7bcc486e80bd223a41c5e4da81db888c",
  "length": 8207930365,
  "parts": {
    "weights": 8206954056,
    "vocabulary": 976309
  },
  "vocab": 151936,
  "context": 2048,
  "bigger_models": true
}
```

- **The same announcement.** It is byte for byte the one the file gives, with the same prices and slot. Without `--from-slot` the slot is picked from `length`, and the warning about [bigger models](#bigger-models) comes from `bigger_models`, as they do from the file. What it prints is what it prints from the file.
- **What is checked, before the key is read or the chain is asked.** The file is JSON with these fields and no others. `sha256` is 64 hex digits. `address` is the one `sha256` gives. `weights` (the header, the weights and the table of where each token's text starts) and `vocabulary` (the tokens' text) add up to `length`. `length` is at most 64 GiB, and `weights`, `vocab` and `context` aren't 0. A file that fails any of these is refused with the reason, and nothing is sent. Then, as from the file, the key has to be the one that adds models on that chain, and `context` has to fit one block's answers (`max_positions`).
- **What can't be checked without the file.** That the facts are a real file's. Of the facts, the announcement carries only `sha256` and `length`, so facts that are wrong there announce a model no file matches: every upload of it is refused, and it never goes live. `retract` takes it back. A wrong `context` or `bigger_models` changes only what the command checks and warns of before it sends.

### Sending a file without the key

Built on 2027-01-01. Once the authority has announced a model, its file can be sent from any machine that has it, with no key: `neuron-node model upload model.nllm --to URL` without `--authority`. A 33 GB file then goes from the machine where it was made, and the computer with the key only announces it.

What the node that makes the blocks takes without the key:

- **Only the file of a model announced and not live yet,** and never more bytes than the announced length. A piece that would go past it is refused.
- **One sender at a time.** Each piece carries a name the sender gives itself (`X-Neuron-Sender`). `neuron-node` makes it from the chain, the model and the first 64 MiB of the file, so a run that was cut off carries on where it stopped, from the same machine or another with the same file. The node keeps the SHA-256 of that name beside what has arrived, as `models/<address>.nllm.sender`. A piece under another name is refused before any of it is read. Once nothing has arrived for 10 minutes, the next sender starts the file again from the beginning.
- **Only the announced file.** The node hashes the file as it arrives. If the last piece would make a file whose SHA-256 isn't the announced one, the node throws away everything that arrived, and nothing takes the model's place.
- **The key comes first.** A piece signed by the authority takes over a file sent without it, which starts again from the beginning. Pieces without the key are then refused until the key's file is whole.
- **Limits.** One piece without the key is read at a time, and 8 MiB at most. It is taken only while the disk has room for the rest of every announced file and 2 GiB more for the chain's blocks, so what strangers send never takes more than the announced files' lengths. The site's server counts each piece as 5 of the sender's calls, as it does a signed one. A signed file keeps the limits it had.

What a stranger can still do:

- **Hold an upload up.** Whoever sends first after the announcement has the file for as long as a piece arrives at least every 10 minutes, and a piece may be a single byte. Meanwhile nobody else can send it without the key. The authority can always take it over with a signed upload.
- **Make the node write and hash up to the announced length, again and again.** A wrong file is thrown away at its end, and the same stranger can start again. Each try costs them as much sending as it costs the node writing.
- **Spoil an upload by someone with the same file.** The sender's name comes from the start of the file, so anyone with the same file, such as a public model converted the same way, can work the name out, send a wrong piece under it, and the file is then thrown away at its end.
- **Nothing a stranger sends goes live.** A file that isn't the announced one never takes the model's place, so the chain and its models are as safe as with the key.

## Bigger models

Built on 2026-12-31, and off on the live chain and on staging. It lets a chain take the files of Qwen3-8B, 14B and 32B, whose sizes are past the chain's old caps and which have an output layer of their own ([docs/model-file.md](model-file.md#who-takes-which-file)).

- **Before the slot, nothing changes.** A model added through the lane is read under the chain's rules, as it always was. A file they refuse, such as one with an output layer of its own, is refused: a block that tries to add it refuses it, and the node that makes the blocks keeps the model waiting and says so in its log. Every block made before the slot replays to the same hashes, with the setting off or set to any later slot.
- **From the slot,** an added model is read under the rules for bigger models: the sizes its header gives, within the file's sanity limits (every sum inside a layer reads at most 131,071 inputs, and the file plus one session of the whole context is at most 2^48 bytes), and an output layer of its own. An announced model that needs them goes live in the first block at or after both its own slot and this one for which the node has the file ready.
- **The rest stays.** A model's address still comes from its file's SHA-256, its weights are still 10 MiB accounts whose hashes are in the state root, and a node keeps those hashes as before. Models placed at genesis, and the programs that run a model step by step, stay under the chain's rules.
- **A node without the file**, which keeps only the model's outline, takes the model as the block records it, as it already did for the file's other checks: the outline has no header to check. The state root of the block that adds the model shows that the outline is the file's.

The setting is in the node's config, beside the other rule changes ([apps/chain/README.md](../apps/chain/README.md#bigger-models)):

```toml
[upgrades]
model_lane = true
bigger_models = true
bigger_models_from = 5000000   # a slot after the chain's newest block
```

No account in the state marks the slot, so nothing in a block's hashes changes at it. The node reads the slot from `genesis.json` each time it builds the chain from its genesis (`Genesis::rollup`, which gives the slot-0 rollup, checked against the recorded genesis blockhash and state root, with every rule change that starts at a slot scheduled), slot 0 included.

It needs the model lane. A new chain made with it has it from genesis. A running chain takes it on at its next start, from `bigger_models_from` (the next block when unset), and writes that slot to `genesis.json` as `upgrades.bigger_models`, where it stays. An older neuron-node then refuses the data dir, and a node that follows the chain needs `neuron-node follow --accept-upgrades` before the slot, as with answer levels. Turn it on for staging first, with a slot a day or so ahead, then for the live chain with a slot of its own.

What limits a big model, worked out for Qwen3-32B at about 33 GB:

| Limit | For 33 GB |
|---|---|
| The longest file that can be announced: 64 GiB (`MAX_MODEL_LEN`) | fits |
| The accounts its weights take, 10 MiB each | about 3,150 |
| Its outline, and what every node keeps of it: 32 bytes an account | about 100 KB |
| Pieces `neuron-node model upload` sends: at most 8 MiB each, each one signed or under the sender's name | about 3,930 |
| Room on the node that gets the file: the file and 2 GiB more | about 35 GB |
| Transactions: the weights never go through one, only the 64-byte announcement | fits |
| What a node that follows the chain downloads: `--max-download-mb`, 8,192 by default | too little: start it with more, put the file in its data dir, or leave the model out with `--models` |
| Memory on a machine that runs the model: the node reads the whole file into memory for the engine, which needs room of its own beside it | more than 33 GB. A machine without the room says so and takes the model's answers as recorded |

## Starting the lane on a running chain

Built on 2026-12-17 too. The lane's rules and the prices used to be genesis accounts, which is why it took a new chain. Now they can appear in a later block instead, set in the node's config and recorded in its genesis file, the way post-quantum keys start at a slot. Blocks before it keep their hashes. A following node takes the change on with `--accept-upgrades`, and one that hasn't stops before that block and says why. How to do both is in [apps/chain/README.md](../apps/chain/README.md#starting-the-lane-on-a-running-chain).

## Answers in blocks

A block record gets two new lists (a third, `added`, came with adding models). They are applied after the block's transactions, in the order recorded:

- `answers`: `{conversation, request_slot, tokens, ended (end of turn, limit, or full), fingerprint, positions_read, positions_written}`
- `expired`: `{conversation, request_slot}`, for requests that waited longer than `lane_expiry_slots`. Their whole fee goes back to the conversation's balance.

An answer applies when the conversation is waiting on that `request_slot`. A block holding any other answer is invalid. If an Ask was cancelled while its reply was being written, the reply is dropped. Applying an answer:

1. appends the reply's words;
2. sets the rng to its state after the last word drawn;
3. charges read price × `positions_read` plus write price × `positions_written` (never more than the fee held);
4. leaves the rest of the fee held in the conversation's balance, which the next Ask spends first and Withdraw or Close returns (so applying an answer touches no account but the conversation);
5. sets the status back to idle.

The block hash gets a new version that commits to the lane's work:
`blockhash = sha256("neuron-block-v3" ‖ parent ‖ slot ‖ time ‖ stateRoot ‖ txRoot ‖ laneRoot)`.
`laneRoot` is a Merkle root over the block's answers and expiries, and all zeros when there are none. getBlock's `neuron` field adds `laneRoot`.

An answer has no signer and no signature, so it is no transaction. Answers are part of what makes a block valid, like its state root.

**Why not an answer transaction signed by the node, the way the bridge relayer works?** Replay would then accept any answer the node's key had signed, and a wrong reply would go unseen unless someone chose to check it. When answers are part of the block, replay and every follower that runs models re-run them, the same way they re-run every Step. This is decision 1 below.

### Work fingerprint

For each pick of the classifier, `h = sha256(h ‖ position ‖ token ‖ the final hidden state's bytes)`: the words written, then the one that ended the turn, if one did. It starts from `sha256("neuron-lane-work-v1" ‖ conversation ‖ request_slot)`. The block records the last `h`. The node serves each position's `h` over RPC for recent answers. When a checker's run disagrees, it can find the first position where the two differ. Settling who is right there takes the key/value cache of every position before it, so the conversation up to that position has to be read again: one position can't be run by itself unless a block also commits to what went into it, and none does. One hash of a few kilobytes per word costs almost nothing.

## The engine

Built in [`packages/model/engine`](../packages/model/engine/README.md), milestones 1 and 2:

- **The question in one pass.** Every word of the question goes through a layer at once, as a matrix × matrix product. Rounding stays per word, and attention stays causal, exactly as on the Step path.
- **Batches.** The next words of different conversations go through a layer together.
- **A whole reply in one call,** with the working memory (the key/value cache) kept in the engine's memory.
- **All processor cores,** or a graphics card, with every layer of a round in one trip to the card.

**Why replies stay bit for bit the same:**

- Each product adds int8 × int8 terms into an int32 that can't overflow (the bound is in `packages/model/engine/README.md`). So the order of adding doesn't change the total, whether it's one word or a batch, one core or many, the processor or a GPU.
- Everything between the products (norms, rounding to 8 bits, the attention softmax, SiLU, sampling) stays per word and runs the same `packages/model/core` code as the Step path.
- The tests: for every scored model, a reply through the lane must match the reply through the Step path token for token. That holds alone and batched with others, on the processor and on a GPU.

**The memory store.** This belongs to the node, outside the chain's state:

- Caches are kept per conversation and word count, in GPU memory, RAM or on disk, and the least recently used is evicted first.
- An evicted cache is rebuilt from the conversation's words in one pass. Exact maths makes the rebuilt cache equal to the original.
- Rebuilding is the node's cost, not the asker's: fees count the words added since the last answer.

**Scheduling:**

- Requests start in the order their Asks landed, and the engine keeps as many running as its memory allows.
- Finished answers go into the next block, up to `lane_max_positions` per block, which keeps each block's replay work steady.
- Words are streamed over RPC as they're written, marked as not on chain.

## Fees and limits

Chain rules, set when the lane starts:

| Rule | What it does | Value |
|---|---|---|
| `model_lane` | turns the lane on | from genesis, or from a later slot (`model_lane_from`) |
| `authority` | the key that may add models | none by default, and then no model can ever be added |
| `bigger_models` | from a slot, added models are read under the rules for bigger models ([above](#bigger-models)) | off by default, with no slot (`bigger_models_from`) |
| `read_price`, `write_price` (each model) | lamports per word read and per word written | 100 and 1,000 by default |
| `lane_expiry_slots` | a request waiting longer than this many slots is expired and refunded | 3,000 by default: 20 minutes at a block every 400 ms |
| `lane_max_positions` | words read plus written that one block's answers may hold. No model with a longer context than this can be added | 4,096 by default, two answers that fill a 2,048-word context. Measured in milestone 3: a block of 1,864 positions took 22.5 seconds to run again on the laptop's processor. It can't be changed once the lane has started. Room for longer contexts later costs slower worst blocks: every node runs them again |
| capacity | words one conversation may hold | at most the model's context (2,048 for the Step path's sessions) |

Fees go where the chain's other fees go: taken from the payer and burned (decision 2).

## RPC additions

The rest of the RPC stays as it is. These are new:

- `getConversation(address)`: the decoded account.
- `laneSubscribe(conversation)`: the words as they're written (marked as not on chain), then the answer when it lands, with its slot.
- `getLaneQueue`: the waiting requests, and each one's place in the queue.
- `getLaneModels`: the live models, which a conversation can be opened with, and those announced and not live yet. With them, `authority`, the key that may add models (null: none can be added), and `biggerModelsFrom`, the slot the chain takes [bigger models](#bigger-models) from (null: it doesn't yet). A model placed at genesis has no `sha256` or `length` here: its file's hash is in the genesis file. The lane's accounts are all small, since a model's weights belong to the model's own address, and they are locked while they are read for this, so nothing else reads them until after.
- `getAnswerTrace(conversation, request_slot)`: each position's fingerprint, for recent answers.
- The words as text, next to the tokens, in `getConversation` and `getBlock` (`laneSubscribe` sends tokens). Turning a question into tokens stays with the client ([apps/chain/node/examples/lane_ask.rs](../apps/chain/node/examples/lane_ask.rs) does it). The text is a convenience, outside the chain's record.

## Checking

- `neuron-node replay` and followers re-run every answer from the state right before it and compare the tokens and the fingerprint. The first difference stops them, as a state root mismatch does.
- A node without the hardware can follow with `--trust-answers`. It applies the recorded answers without re-running them, and its log and its reports say so. On a chain with the lane a report has `answers`: how many answers the node saw and ran again, from which block.
- Replay takes longer the more model work a chain has done. Snapshots, already built, let a new follower start near the tip.
- The sequencer makes the blocks, and anyone can check every one. Fraud proofs on Solana are next.

## What stays

- `neuron_llm` and the Step path stay, unchanged, on a chain with the lane. It is the same program as on Solana's main network, and the reference the lane is tested against.
- The live chain took the lane on in place at block 4,047,724 (2026-12-18), with its history (decision 3).
- Settlement checkpoints to Solana, the bridge code and the follower stay as they are, apart from the new block hash version and the `--trust-answers` flag.

## Risks

- **Model maths becomes part of block validity.** A bug that makes the engine give different results on different machines would stop followers. Guarding against it: the tests against the Step path, the same check run by the node when it starts (`neuron-llm lane --check`, on its processor or its card), and follower reports.
- **Big models need a GPU machine.** On the test network the node writes on its host's processor, and operators' cards share the work (decision 4).
- **Floods of requests.** Fees, mempool limits, expiry and the per-block cap hold the queue in check.
- **Long contexts.** Agents need far longer conversations. Longer contexts come with milestone 6.
- **Everything asked and answered on the lane is public,** and the pages that offer it say so. Private mode is rolling out as a path of its own.

## Milestones

1. **Engine, on the processor:** reading in one pass, batches, a whole reply in one call, every core. Proven identical to the Step path for all seven scored models, with words a second measured on the laptop. No chain change.

   Built on 2026-12-15 in [`packages/model/engine`](../packages/model/engine/README.md). The engine leaves every session byte for byte where the Step path leaves it, on all seven models. On the laptop, Qwen3-4B reads the long test's question of 1,827 tokens in 18.5–21 seconds (760 on the local chain), writes one reply at 17–20 tokens a second (2.7 on the chain) and 16 replies at once at 88–96 tokens a second in all.
2. **Engine, on a GPU:** a whole layer per trip, with the same proofs. Then the one-day rented-GPU test with Qwen3-4B.

   Built on 2026-12-15 in the same crate (`--features gpu`, through wgpu: Metal on a Mac, Vulkan on Linux). Every layer of a round goes to the card in one trip, and the check passes on all seven models on the card, in all four ways. On the laptop's built-in graphics, Qwen3-4B reads the 1,827-token question in 15.6–16.2 seconds and writes one reply at 22.4–22.6 tokens a second. The rented-GPU test is next.
3. **The lane on a local chain:** the `model_lane` rule, the built-in lane program, answers in blocks, block hash v3, replay that re-runs answers, fees, expiry and the RPC.

   Built on 2026-12-16 ([apps/chain/README.md](../apps/chain/README.md#the-model-lane)). On a local chain with Qwen3-4B, on the laptop's processor, a 32-word question was answered in a block 4.6 seconds after its Ask landed, 3 of them spent reading the model the first time. A follow-up took 0.47 seconds, since the engine keeps a conversation's working memory between turns. A long question, 1,664 words read and 200 written, took 21.2 seconds. Three questions asked together ran as one batch and landed in one block. Replaying the chain ran all seven answers again and got the same words and fingerprints. Followers run answers again too, and stop at a changed one; milestone 4 put that in their reports.
4. **Followers check answers,** and their reports say whether they did.

   Built on 2026-12-16. A report on a chain with the lane is version 2 and says either from which block the node has run every answer again or that it took them as recorded. The data dir keeps that between starts, so a node that trusted answers and then runs them speaks for the answers from then on. The story's driver, which collects reports, takes version 2 and lists what it said, and turns down a version 2 report that leaves it out. A report that disagrees names the answer and the first different word ([what a report may hold](checking-answers.md#what-a-report-may-hold)). Followers already ran each answer again from milestone 3. The node's health check stays as Solana's, about making blocks.
5. **Clients:** /cli/ and the story's driver move to the lane on a local chain. Then a test network on GPU hosting.

   The first half was built on 2026-12-16: `packages/lane-client/lane.ts` has the calls the story and readers' terminals already made of a session, on a lane conversation, and `npm run api -- --lane` runs both on a local chain with the lane ([packages/model/README.md](../packages/model/README.md#agent-terminal)). With SmolLM2-360M on the laptop, a story line takes 0.1 to 0.4 seconds and one transaction, against 0.9 to 5.8 seconds and 283 to 966 transactions on the Step path. A reader's question was answered in 78 milliseconds and a follow-up in 126. A kept chain carries the story on across a restart, and replaying it ran all 22 answers again and matched. Both pages say which block a lane answer is in. Their opening words say every word is chosen on chain, true of the live story; they change with decision 3. The live chain took the lane on at block 4,047,724 (2026-12-18), on the service's processor (decisions 3 and 4).
6. **An agent-ready model:** the mixture-of-experts layer type (models like Qwen3-30B-A3B, which has 30 billion parameters and uses 3 billion of them for each word) and longer contexts. This needs a design of its own.

## Decisions

1. **How answers are trusted:** as part of each block's validity (recommended), or as transactions signed by a node key. Decided 2026-12-15: part of each block's validity.
2. **Fees:** what they're paid in, and who receives them, are set before mainnet. On the test network they are burned.
3. **The live story:** keep its chain running beside the new one, or move it over and start a new chapter. Since 2026-12-17 there is a third way: the live chain itself takes the lane on. Decided 2026-12-20 for the test network: the live chain takes the lane on from a set block, keeping its genesis, history and registration on Solana, and the story starts a new chapter. A backup is taken first.
4. **Hosting:** where the lane chain's node runs (it needs a GPU), and the monthly budget for it. Decided 2026-12-20 for the test network: the node stays on the `terminal` service's processor, which writes the answers itself with SmolLM2-360M-Instruct and reads every lending machine's answer again before a block holds it. No server with a graphics card is rented, and lending machines share the work. Mainnet hosting is a separate decision.
5. **The first model on the lane:** Qwen3-4B-Instruct-2507 (recommended). It's already converted and scored, and it got all five chat questions right. Decided 2026-12-15: Qwen3-4B-Instruct-2507.
