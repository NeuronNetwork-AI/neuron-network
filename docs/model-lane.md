# The model lane (design draft)

Status: draft, written 2026-12-15. Milestones 1 and 2, the engine on the processor and on a graphics card, are built (see Milestones); nothing else is. Each milestone needs its own go.

## In plain words

Today a model on Neuron Network writes its reply through thousands of ordinary transactions. Each word Qwen3-4B writes takes 40 of them, and a full block holds 16, so the chain spends much of its time on the bookkeeping around the maths.

The model lane is a second way to use a model. An agent sends one transaction that asks a model something and puts down a fee. The node's own engine then writes the whole reply in one go: it reads the question in one pass, uses every processor core or a GPU, and serves many agents at the same time. The reply is recorded in a later block, where anyone can read it and any program can act on it. The maths still uses whole numbers only, so anyone who runs the same request again gets the same reply, bit for bit. That is what keeps a reply checkable.

What stays the same:

- Everything Solana-shaped: transactions, signatures, accounts, programs, wallets and RPC. Solana programs still run unchanged.
- The model on Solana's main network. It runs under Solana's own rules and isn't touched.
- Models are placed in the chain's first block and locked, so nobody can swap them.
- The maths, and therefore the replies: a reply through the lane is the same as the one today's step-by-step path writes.

What changes:

- It's a new chain. Every rule change so far (`big_models`, `wide_models`) has needed one.
- The model's working memory of a conversation leaves the chain's state. The chain keeps the words, and any node can rebuild the memory from them.
- Checking a reply means running the model again, which for big models takes a GPU.

What it should give us: faster words for each reader, much faster reading of long questions, and many readers served at once. How much faster is what milestones 1 and 2 measure. This draft doesn't promise a number.

## Why today's path is slow

Measured with Qwen3-4B-Instruct-2507 on a local chain, on an M4 Pro laptop ([apps/chain/README.md](../apps/chain/README.md), "Wide models"):

| | Today |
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
  E-->>A: words as they are written (not on chain yet)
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
| sampling | `temp_q16`, `min_p_q16`, `repeat_q16` and `repeat_window`, as sessions have today |
| rng | the xorshift64* state, seeded at Open and advanced once per sampled token, as in a session today |
| capacity, n_tokens | capacity is at most the model's context |
| last fingerprint | the work fingerprint of the last answer (see below) |
| tokens | u32 each |
| level | one byte at offset 116: 0 when none was given, 1 for level 0, 2 for level 1. A conversation made before levels has zeros there, so it is byte for byte as it was |

The rent deposit is sized for the capacity at Open and returned at Close. There are no cache parts, and no key/value cache in state.

## The lane program

It's built into the node at a fixed address, as Solana's System program is, not deployed as an sBPF program. All it does is check requests and move fees. Built into the node, it has no compute-limit work-arounds and can't be redeployed. Solana programs reach it by CPI, the same way they reach the System program. A program can ask a question and act on the answer in a later transaction, as the guarded vault acts on the Spend judge's answer today.

| Instruction | Who may call it | What it does |
|---|---|---|
| Open `{id, model, capacity, sampling, seed}` | anyone, who becomes the owner | creates the conversation; the owner pays the rent |
| Add `{tokens}` | the owner, while idle | appends words. A long question takes several Adds, since a transaction holds 64 KiB |
| Ask `{max_new, max_fee}` | the owner, while idle | holds the fee (read price × the words added since the last answer, plus write price × `max_new`), and sets the status to waiting |
| Cancel | the owner, while waiting | moves the held fee back to the conversation's balance and sets the status back to idle |
| Rewind `{n_tokens}` | the owner, while idle | keeps the first `n_tokens` words, as Rewind does today |
| Withdraw `{lamports}` | the owner | takes lamports from the conversation's balance (never its rent or a fee held) |
| Close | the owner | returns the rent, the balance and any held fee |

For a short question, Add and Ask go in one transaction.

### Answer levels

Not live on any chain yet. Open may end with one more byte, the level, with a fifth account: the levels account, at the address of the seed `levels` under the lane program. That account exists only from a slot a chain sets in advance (or from genesis on a new chain). Before it, an Open with a level byte fails as a wrong length always did, with the same compute units, so every block already made replays to the same hashes.

From the slot on, a conversation opened without a level is level 1. Level 1 answers are read again by another operator's machine when there is one, and by the node's own card when there is not. Level 0 answers are read again only by the secret share that chooses which answers get a second look, as before. The level is chosen by the app's builder. The node's side is in [Checking answers](checking-answers.md).

Three more are for the key that may add models, the `authority` in the lane's rules:

| Instruction | Who may call it | What it does |
|---|---|---|
| Announce `{sha256, length, read_price, write_price, from_slot}` | the authority | says which model is coming and from which slot |
| Retract | the authority, before the model is live | takes an announcement back |
| SetAuthority `{new or none}` | the authority, and the new key | hands the authority over, or gives it up for good |

A lane made before these three existed has rules without a place for an authority. There they are still unknown instructions and fail as such, so its blocks replay to the same hashes.

## Adding a model

Built on 2026-12-17. Before it, a new model meant a new chain.

The weights of a model are gigabytes, so they can't go through transactions (64 KiB each). What has to be agreed on is which bytes they are, and a hash settles that. So a model comes in two parts: a signed announcement on chain with its hash, and the file itself, which each node gets and checks on its own. The block that adds it then puts every byte in the chain's state, as genesis does with its models. Nobody is asked to trust the file: a node with other bytes has another hash and can't go on.

- **The block loop never waits.** A node prepares the file (checks it, cuts it into 10 MiB accounts and hashes each one) beside the block loop. The model goes live in the first block at or after its slot whose maker has it ready.
- **The address comes from the hash,** and so do the addresses of the weights' accounts. The accounts belong to the model's own address, which no program or key can sign for, and a transaction that names one as writable is refused. So a live model can't be changed by anyone, the authority included.
- **The block says so.** A block record gets a third list, `added`, applied before the expiries and answers. It is part of `laneRoot`.
- **The key stays home.** Whoever holds the authority's key announces the model and sends its file over the chain's public address, from any computer. Each piece is signed by that key. The node that makes the blocks never holds it.
- **Snapshots and followers.** A snapshot names the added models and leaves out their weights, which are in the files. A following node gets the files from the node it follows and checks them against the hashes in its own state.
- **Who may do it.** One key to start with. It can be handed to a shared key or to a program later, or given up.

Not part of this: new model types, which need a new neuron-node before the slot a model of that type goes live; changing a live model's prices; and removing a model, since old conversations and replay need it. Every added model stays in the memory of every node, so the size of the chain's state grows with each one.

## Starting the lane on a running chain

Built on 2026-12-17 too. The lane's rules and the prices used to be genesis accounts, which is why only a new chain could have it. Now they can appear in a later block instead, set in the node's config and recorded in its genesis file, the way post-quantum keys start at a slot. Blocks before it keep their hashes. A following node takes the change on with `--accept-upgrades`, and one that hasn't stops before that block and says why. How to do both is in [apps/chain/README.md](../apps/chain/README.md#starting-the-lane-on-a-running-chain).

## Answers in blocks

A block record gets two new lists (a third, `added`, came with adding models). They are applied after the block's transactions, in the order recorded:

- `answers`: `{conversation, request_slot, tokens, ended (end of turn, limit, or full), fingerprint, positions_read, positions_written}`
- `expired`: `{conversation, request_slot}`, for requests that waited longer than `lane_expiry_slots`. Their whole fee goes back to the conversation's balance.

An answer applies only if the conversation is still waiting on that `request_slot`. A block holding any other answer is invalid. If an Ask was cancelled while its reply was being written, the reply is simply dropped. Applying an answer:

1. appends the reply's words;
2. sets the rng to its state after the last word drawn;
3. charges read price × `positions_read` plus write price × `positions_written` (never more than the fee held);
4. leaves the rest of the fee held in the conversation's balance, which the next Ask spends first and Withdraw or Close returns (so applying an answer touches only the conversation);
5. sets the status back to idle.

The block hash gets a new version that commits to the lane's work:
`blockhash = sha256("neuron-block-v3" ‖ parent ‖ slot ‖ time ‖ stateRoot ‖ txRoot ‖ laneRoot)`.
`laneRoot` is a Merkle root over the block's answers and expiries, and all zeros when there are none. getBlock's `neuron` field adds `laneRoot`.

Answers aren't transactions: they have no signer and no signature. They are part of what makes a block valid, like its state root.

**Why not an answer transaction signed by the node, the way the bridge relayer works?** Replay would then accept any answer the node's key had signed, and a wrong reply would only be caught by someone who chose to check it. When answers are part of the block, replay and every follower that runs models re-run them, the same way they re-run every Step today. This is decision 1 below.

### Work fingerprint

For each pick of the classifier, `h = sha256(h ‖ position ‖ token ‖ the final hidden state's bytes)`: the words written, then the one that ended the turn, if one did. It starts from `sha256("neuron-lane-work-v1" ‖ conversation ‖ request_slot)`. The block records the last `h`. The node serves each position's `h` over RPC for recent answers. When a checker's run disagrees, it can find the first position where the two differ. Settling who is right there takes the key/value cache of every position before it, so the conversation up to that position has to be read again: one position can't be run by itself unless a block also commits to what went into it, and today none does. One hash of a few kilobytes per word costs almost nothing.

## The engine

Built in [`packages/model/engine`](../packages/model/engine/README.md), milestones 1 and 2:

- **The question in one pass.** Every word of the question goes through a layer at once, as a matrix × matrix product. Rounding stays per word, and attention stays causal, exactly as today.
- **Batches.** The next words of different conversations go through a layer together.
- **A whole reply in one call,** with the working memory (the key/value cache) kept in the engine's memory.
- **All processor cores,** or a graphics card, with every layer of a round in one trip to the card.

**Why replies stay bit for bit the same:**

- Each product adds int8 × int8 terms into an int32 that can't overflow (the bound is in `packages/model/engine/README.md`). So the order of adding doesn't change the total, whether it's one word or a batch, one core or many, the processor or a GPU.
- Everything between the products (norms, rounding to 8 bits, the attention softmax, SiLU, sampling) stays per word and runs the same `packages/model/core` code as today.
- The tests: for every scored model, a reply through the lane must match the reply through today's Step path token for token. That holds alone and batched with others, on the processor and on a GPU.

**The memory store.** This belongs to the node and isn't part of the chain's state:

- Caches are kept per conversation and word count, in GPU memory, RAM or on disk, and the least recently used is evicted first.
- A missing cache is rebuilt from the conversation's words in one pass. Exact maths makes the rebuilt cache equal to the original.
- Rebuilding is the node's cost, not the asker's: fees count only the words added since the last answer.

**Scheduling:**

- Requests start in the order their Asks landed, and the engine keeps as many running as its memory allows.
- Finished answers go into the next block, up to `lane_max_positions` per block, which keeps each block's replay work steady.
- Words are streamed over RPC as they're written, marked as not yet on chain.

## Fees and limits

Chain rules, set when the lane starts:

| Rule | What it does | Value |
|---|---|---|
| `model_lane` | turns the lane on | from genesis, or from a later slot (`model_lane_from`) |
| `authority` | the key that may add models | none by default, and then no model can ever be added |
| `read_price`, `write_price` (each model) | lamports per word read and per word written | to decide. 100 and 1,000 hold the place until then |
| `lane_expiry_slots` | a request still waiting after this many slots is expired and refunded | 3,000 by default: 20 minutes at a block every 400 ms |
| `lane_max_positions` | words read plus written that one block's answers may hold. No model with a longer context than this can be added | 4,096 by default, two answers that fill a 2,048-word context. Measured in milestone 3: a block of 1,864 positions took 22.5 seconds to run again on the laptop's processor. It can't be changed once the lane has started. Room for longer contexts later costs slower worst blocks: every node runs them again |
| capacity | words one conversation may hold | at most the model's context (2,048 for today's sessions) |

Fees go where today's fees go, taken from the payer and paid to nobody, until decision 2.

## RPC additions

The rest of the RPC stays as it is. These are new:

- `getConversation(address)`: the decoded account.
- `laneSubscribe(conversation)`: the words as they're written (marked as not on chain), then the answer when it lands, with its slot.
- `getLaneQueue`: the waiting requests, and each one's place in the queue.
- `getLaneModels`: the live models and the announced ones.
- `getAnswerTrace(conversation, request_slot)`: each position's fingerprint, for recent answers.
- The words as text, next to the tokens, in `getConversation` and `getBlock` (`laneSubscribe` sends tokens). Turning a question into tokens stays with the client ([apps/chain/node/examples/lane_ask.rs](../apps/chain/node/examples/lane_ask.rs) does it). The text is only a convenience and isn't part of the chain.

## Checking

- `neuron-node replay` and followers re-run every answer from the state just before it and compare the tokens and the fingerprint. The first difference stops them, as a state root mismatch does today.
- A node without the hardware can follow with `--trust-answers`. It applies the recorded answers without re-running them, and its log and its reports say so. On a chain with the lane a report is version 3, with `answers`: how many answers the node saw and ran again, from which block.
- Replay takes longer the more model work a chain has done. Snapshots, already built, let a new follower start near the tip.
- Until fraud proofs exist on Solana, this is still the day-one version: we make the blocks, and anyone can check them.

## What we keep

- `neuron_llm` and the Step path stay, unchanged, on a chain with the lane. It is the same program as on Solana's main network, and the reference the lane is tested against.
- The live chain keeps running on today's rules until the story moves (decision 3). It can move in place now, with its history.
- Settlement checkpoints to Solana, the bridge code and the follower stay as they are, apart from the new block hash version and the `--trust-answers` flag.

## Risks

- **Model maths becomes part of block validity.** A bug that makes the engine give different results on different machines would stop followers. Guarding against it: the tests against the Step path, the same check run by the node when it starts (`neuron-llm lane --check`, on its processor or its card), and follower reports.
- **The node needs a GPU machine.** Railway has none, so the lane chain needs new hosting and a budget (decision 4).
- **Floods of requests.** Fees, mempool limits, expiry and the per-block cap hold the queue in check.
- **Long contexts.** Conversations hold 2,048 words today, and agents need far more. That engine work comes after this design.
- **Everything asked and answered is public,** as it is today. Never promise private chats.

## Milestones

Each needs its own go.

1. **Engine, on the processor:** reading in one pass, batches, a whole reply in one call, every core. Proven identical to the Step path for all seven scored models, with words a second measured on the laptop. No chain change.

   Built on 2026-12-15 in [`packages/model/engine`](../packages/model/engine/README.md). The engine leaves every session byte for byte where the Step path leaves it, on all seven models. On the laptop, Qwen3-4B reads the long test's question of 1,827 tokens in 18.5–21 seconds (760 on the local chain), writes one reply at 17–20 tokens a second (2.7 on the chain) and 16 replies at once at 88–96 tokens a second in all.
2. **Engine, on a GPU:** a whole layer per trip, with the same proofs. Then the one-day rented-GPU test with Qwen3-4B.

   Built on 2026-12-15 in the same crate (`--features gpu`, through wgpu: Metal on a Mac, Vulkan on Linux). Every layer of a round goes to the card in one trip, and the check passes on all seven models on the card, in all four ways. On the laptop's built-in graphics, Qwen3-4B reads the 1,827-token question in 15.6–16.2 seconds and writes one reply at 22.4–22.6 tokens a second. The rented-GPU test is next.
3. **The lane on a local chain:** the `model_lane` rule, the built-in lane program, answers in blocks, block hash v3, replay that re-runs answers, fees, expiry and the RPC.

   Built on 2026-12-16 ([apps/chain/README.md](../apps/chain/README.md#the-model-lane)). On a local chain with Qwen3-4B, on the laptop's processor, a 32-word question was answered in a block 4.6 seconds after its Ask landed, 3 of them spent reading the model the first time. A follow-up took 0.47 seconds, since the engine keeps a conversation's working memory between turns. A long question, 1,664 words read and 200 written, took 21.2 seconds. Three questions asked together ran as one batch and landed in one block. Replaying the chain ran all seven answers again and got the same words and fingerprints. Followers run answers again too, and stop at a changed one; their reports don't say so yet (milestone 4).
4. **Followers check answers,** and their reports say whether they did.

   Built on 2026-12-16. A report on a chain with the lane is version 2 and says either from which block the node has run every answer again or that it took them as recorded. The data dir keeps that between starts, so a node that trusted answers and then runs them only speaks for the answers after that. The story's driver, which collects reports, takes version 2 and lists what it said, and turns down a version 2 report that leaves it out. A report that disagrees names the answer and the first different word, or says the words were the same and the fingerprint wasn't. Followers already ran each answer again from milestone 3. The node's health check stays as Solana's, about making blocks.
5. **Clients:** /cli/ and the story's driver move to the lane on a local chain. Then a test network on GPU hosting.

   The first half was built on 2026-12-16: `packages/lane-client/lane.cjs` has the calls the story and readers' terminals already made of a session, on a lane conversation, and `npm run terminal -- --lane` runs both on a local chain with the lane ([packages/model/README.md](../packages/model/README.md#agent-terminal)). With SmolLM2-360M on the laptop, a story line takes 0.1 to 0.4 seconds and one transaction, against 0.9 to 5.8 seconds and 283 to 966 transactions on the Step path. A reader's question was answered in 78 milliseconds and a follow-up in 126. A kept chain carries the story on across a restart, and replaying it ran all 22 answers again and matched. Both pages say which block a lane answer is in. Their opening words still say every word is chosen on chain, true of the live story; they change with decision 3. The test network waits on decision 4.
6. **An agent-ready model:** the mixture-of-experts layer type (models like Qwen3-30B-A3B, which has 30 billion parameters and uses 3 billion of them for each word) and longer contexts. This needs a design of its own.

## Decisions for you

1. **How answers are trusted:** as part of each block's validity (recommended), or as transactions signed by a node key. Decided 2026-12-15: part of each block's validity.
2. **Fees:** what they're paid in, and who receives them.
3. **The live story:** keep its chain running beside the new one, or move it over and start a new chapter. Since 2026-12-17 there is a third way: the live chain itself takes the lane on. Decided 2026-12-20 for the test network: the live chain takes the lane on from a set block, keeping its genesis, history and registration on Solana, and the story starts a new chapter. A backup is taken first.
4. **Hosting:** where the lane chain's node runs (it needs a GPU), and the monthly budget for it. Decided 2026-12-20 for the test network: the node stays on the `terminal` service's processor, which writes the answers itself with SmolLM2-360M-Instruct and reads every lending machine's answer again before a block holds it. No server with a graphics card is rented, and lending machines share the work. Mainnet isn't decided.
5. **The first model on the lane:** Qwen3-4B-Instruct-2507 (recommended). It's already converted and scored, and it got all five chat questions right. Decided 2026-12-15: Qwen3-4B-Instruct-2507.
