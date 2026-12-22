# Checking answers without a rig (design draft)

Status: draft, written 2026-12-17. Steps 1 and 2 are built: the one-pass check in the engine ([packages/model/engine](../packages/model/engine/README.md#checking-an-answer-in-one-pass)) and the `check-answer` command ([rollup](../apps/chain/README.md#checking-one-answer)). They have run on local chains only. The rest is a plan. The timings marked "measured" are from one laptop. It belongs to the model lane ([model-lane.md](model-lane.md)), which says how answers are written and recorded.

## In plain words

When you ask a model on Neuron Network a question, the answer is recorded in a block. Today a node that checks the chain writes every answer again and compares. That works while there are few answers. With 30 graphics cards writing at once, a checker would need about 30 cards too, and "anyone can check" would stop being true.

This design keeps it true in two ways:

- **Anyone can check any one answer completely, on an ordinary laptop.** The engine checks a Qwen3-4B answer of 200 words to a question of 100 in about 2.5 seconds, with no graphics card and 0.6 GB of working memory.
- **A node checks as many answers as its computer can keep up with,** picked in secret. We can't know which ones will be looked at, so we can't write only those honestly.

It also has us check answers on a second card before they go into a block, because a card that adds wrong would otherwise put a wrong answer on chain for good.

None of this changes the chain's rules.

## What can go wrong

| | What happens | Who should catch it |
|---|---|---|
| A faulty card | It adds wrong now and then, and an answer comes out different | Us, before the block |
| A cheaper model | We run a smaller model and say it was the big one. Nearly every answer is wrong | Any node that checks a few |
| One changed answer | We alter what one person was told | That person, or a node that happens to pick it |
| An answer never given | A request is ignored | Already handled: it expires on chain and the fee goes back |

The model's maths uses whole numbers only, so everyone who runs an answer again gets the same bytes. There is never a judgement call about whether two results are close enough. Projects that use ordinary floating-point maths have to build around that (see "Where this comes from").

## Reading an answer instead of writing it

Writing has to go one word at a time, because each word depends on the one before. Checking doesn't. The answer is already known, so the whole text goes through the model in one pass, and at each place where a word was picked the checker asks whether the model would pick that word. If every pick matches, so do the answer, the sampling and the fingerprint.

Measured with Qwen3-4B on a laptop (Apple M4 Pro). Answers are 200 words, or tokens, after a question of 100.

| | Writing | Checking in one pass |
|---|---|---|
| One answer, on the graphics card | 10.2 s | 2.2 s |
| 4 at once, on the card | 15.1 s | 8.7 s |
| 16 at once, on the card | 40.5 s | 34.5 s |
| One answer, on the processor, a layer at a time | 10.5 s with the whole model loaded | 2.1 to 2.6 s |
| The same after 1,600 words of conversation | | 18 to 20 s |

Every pick matched in every run, and changing one word of an answer was caught each time.

Two things follow:

- **One pass alone isn't enough.** It is nearly five times quicker than writing a single answer, but a busy card writes 16 at once, and against that it saves only a sixth. A checker still can't keep up with 30 cards, so nodes have to pick.
- **The model doesn't have to fit in memory.** The whole text goes through layer 1, then all of it through layer 2, so a checker loads one layer, uses it and drops it. It needs 0.55 to 0.58 GB of its own memory for a model of 4 GB. With the whole model loaded, the short answer takes 1.8 seconds.

The model was already in the laptop's file cache for these runs. The first check after a restart also waits for 4 GB to come off the disk. A computer with little memory reads it each time, which hasn't been tested.

For a 32 billion parameter model, about eight times the work, the same laptop should take around 17 seconds for the short answer and 2 to 3 minutes for the long one. It would need 32 GB of disk and 1 to 2 GB of memory. These are estimates.

## 1. Check one answer

Built on 2026-12-17.

```
neuron-node check-answer --from https://neuronnetwork.dev <conversation> [<slot>]
```

That address will work once the live chain has the model lane. Until then it runs against a local chain.

It fetches the model once, reads the answer through it, and says whether the model writes that answer. No copy of the chain is needed. To be worth something, it also has to show that this is the answer the chain recorded, and not just one our server sent. So it checks a line of hashes that ends on Solana:

| What | How it is shown |
|---|---|
| The answer is in block B | Its path to the block's `laneRoot` |
| What was asked, of which model, with which sampling | The conversation's account as it waited, with its path to the state root of block B − 1 |
| Which file is the model | Its fingerprint, in the model's account in that same state. A model added later has an address made from its file's hash |
| Block B is part of the chain on Solana | The headers from B − 1 to the next checkpoint, each naming the one before by its hash. The checkpoint is read from Solana itself |

The conversation has to be shown from before the answer. Once the answer is in, the account no longer says how long the answer could be, or where the sampling stood when it began. So a node makes this proof as it makes the block, and keeps it.

Measured with Qwen3-4B on the laptop, on a local chain: 26 seconds the first time, with fetching the 4 GB file from a node on the same laptop, and just under 4 seconds after that. About 1.5 seconds of those go on hashing the file, which is done every time.

What limits it:

- **A day.** A node keeps these proofs for 216,000 blocks, about a day (`[lane] proof_slots`). After a restart it has only those of the blocks it ran again. Someone who wants to check an answer later has to keep the proof, and the command can't save one yet.
- **Old answers cost headers.** Solana lists a chain's newest eight checkpoints, so the headers have to reach one of those. That is about 3 MB for an answer an hour old and 75 MB for one a day old.
- **A new answer waits for its checkpoint.** At one every 150 blocks that is up to a minute. Until then the check says the answer is right and that nothing on Solana shows the chain recorded it.
- **Which chain.** Anyone can register a chain on our settlement program. `--chain-id` says which one is meant.

## 2. Nodes that check what they can

`neuron-node follow` gets `--check-answers`:

| Value | What the node does |
|---|---|
| `auto` (the new default) | every answer while it keeps up, otherwise as many as it can |
| `all` | every answer, or it falls behind (today's behaviour) |
| `1/20` | one in twenty |
| `none` | takes answers as recorded (today's `--trust-answers`) |

Whatever the setting, the node still runs every transaction of every block and compares every state root.

**What it picks.** The node makes a secret when it starts and keeps it to itself. It picks a conversation when `sha256(secret ‖ conversation)` falls under a threshold that moves with how far behind it is. Nothing about the choice is public, so we can't avoid it. A choice worked out from public data, such as the block's hash, would be open to us: we make the blocks, and could try again until the wrong answer wasn't picked.

**Whole conversations.** One pass over a finished conversation checks every answer in it. The node waits until a picked conversation has been quiet for ten minutes, or for an hour at most, then checks all of it at once. Closing a conversation doesn't cut the wait short. A conversation of ten turns costs one pass over its final text, not ten growing ones. A Rewind starts a new branch, and each branch is a pass.

**What the node holds, and what it loses.** A picked answer is held in memory with its question until its pass. The node holds at most 128 MB of words: past that it runs the oldest conversation early. Questions that grow from one another in a conversation are held once, so a long conversation costs its final text, not each step of it. When the share is every answer (`all`, or `auto` while the node keeps up) nothing is held and each answer is run as its block comes. What is held is saved beside each snapshot the node writes, including the one it writes when asked to stop, so a stop runs none of it and is over as soon as the snapshot is written, well inside a host's shutdown grace. A restart, after a stop, a crash or a kill, takes back what was held at the snapshot it starts from, and replays the blocks after it with a new secret, so it picks again from those. What it takes back or picks again from blocks it had already been through is checked when due and isn't counted again in its reports. The file tells whoever reads it which conversations were picked. It stays in the operator's data dir and nothing sends it anywhere: a writer would have to read that machine's disk.

**Keeping the choice secret.** A writer who could see which of their conversations a node ran could write honestly in those. The node's report says how many answers it ran, and the time a conversation is run would give it away, so two things blur it. Each held conversation waits a random extra time of up to ten minutes, drawn from the node's secret, so the pass comes between ten and twenty minutes after the last word, closed or not: a writer who closes a conversation learns nothing from when it is run. And a report that says `picked` gives `run` rounded down to a multiple of a twentieth of the answers seen (at least 10), and counts each conversation's pass for at most a tenth of that step (a two-hundredth of the answers seen, at least 1), however many answers it held. So one conversation's pass, even a long one while few answers have been seen, rarely moves it, and `run` can be lower than what was run but never higher. `seen` and, for `all` and `none`, `run` are exact, because nothing about them is secret. This is not a proof: a writer who makes many conversations at once and watches the reports for long enough learns something, but not which of their own were run.

**When one is wrong.** The node stops, as it does today, and its report names the answer and the first word that differs. Anyone can then run `check-answer` on that one answer and see for themselves within seconds. Nobody has to take the reporter's word for it, or ours.

**Reports** become version 3, and say how many answers the node has seen and how many it ran:

```
"answers": { "mode": "picked", "from": 120400, "seen": 81200, "run": 4060 }
```

The Operators page shows that as "checked 1 in 20 answers". Its lead says an operator's node runs every block again and checks as many of the language model's answers as it can, and each row says how many it checked.

### How likely is a wrong answer to be caught?

By at least one checker, when each picks on its own:

| Each node checks | Nodes | 1 wrong answer | 10 | 100 |
|---|---|---|---|---|
| 1 in 20 | 1 | 5% | 40% | 99.4% |
| 1 in 20 | 10 | 40% | 99.4% | over 99.9% |
| 1 in 20 | 50 | 92% | over 99.9% | over 99.9% |
| 1 in 100 | 1 | 1% | 10% | 63% |
| 1 in 100 | 10 | 10% | 63% | over 99.9% |
| 1 in 100 | 50 | 39% | 99.3% | over 99.9% |

This counts wrong answers in different conversations. Running a cheaper model is caught almost at once. A single altered answer may slip past every node, and that is what `check-answer` is for: the person who asked can always check their own.

One laptop that did nothing else could check about 35,000 short answers a day. At 800,000 answers a day, our estimate for 30 cards at the laptop's speed, that is about 1 in 23. Faster cards would write more, and the same laptop would cover a smaller share.

## 3. A second look before the block

An answer in a block can't be taken back, and a consumer graphics card can make a mistake without noticing. So an answer is checked on a different card from the one that wrote it before it is handed to the block.

- **While cards are idle,** every answer is checked. It costs nothing but power, and adds about 2 seconds to a short answer on the laptop's card.
- **When every card is busy,** one in ten. Checking all of them would cut what the rig can write to a little over half.
- **If one is wrong,** it isn't recorded. The request runs again, the card that wrote it is taken out, and its other finished answers are checked before they are used.

This needs a node that runs several cards, which it can ("Several cards" in [apps/chain/README.md](../apps/chain/README.md#the-model-lane)).

## 4. Levels: the app chooses

Built on 2026-12-21, for the test network only. An app's builder picks a level once, the app puts it on every conversation it opens, and the conversation keeps it on the chain.

- **Level 0:** the answer is used as the card that wrote it sent it, except for a secret random share that the node reads again first (the draw of the second look, so no machine can tell which).
- **Level 1:** a card other than the writer reads it again, every time, before a block holds it: another operator's machine when there is one, and this node's own card when there isn't. The writer is never given its own answer to read. Only when no card but the writer works, as on a node with one card, does the answer wait a bounded time for a machine and then get read again on the card that wrote it, as a last resort. That isn't a second check, and the log and `getLaneQueue` mark it so.
- **No level:** level 1 from the levels slot on. Before it, and on a chain without levels, a lending machine's answers got that anyway and the node's own cards' answers keep the second look's shares.

A wrong answer found at either level isn't recorded, the request is written again elsewhere, and the writer loses a chance. The rule starts from a set slot (`[upgrades] answer_levels`), and a chain replays as before until then ([apps/chain/README.md](../apps/chain/README.md#levels-how-many-times-an-apps-answers-are-checked)).

## Later: checking one layer

A model that doesn't fit on a checker's disk, or a check in a phone or a browser, needs something smaller. Each answer could also commit to the numbers passed from every layer to the next. A checker would then take a single layer, download what went into it, and see whether the committed output comes out.

Measured with a prototype on the laptop's processor for Qwen3-4B, the layer check took 0.04 seconds for 300 words, with a 3.1 MB download and 101 MB of the model.

It isn't in the first version, for three reasons:

- It changes what a block records, so it needs a chain upgrade.
- The numbers between layers come to 114 MB for a 300-word answer, too much to keep. We would have to run the answer again to serve them, so light checkers would cost us work.
- To bound that cost, everyone would check the same few layers. They'd have to be chosen after the block by something we don't control, such as the hash of a later Solana block.

A dispute settled by a program on Solana would need the same commitments, taken further down to single products. That belongs with fraud proofs, which are parked.

[model-lane.md](model-lane.md) says a later challenge "can re-run just that one position". That's only true with these commitments. Without them, one position needs the working memory of every position before it, so checking it means reading the text up to there.

## What this doesn't give

- **Payment or punishment.** A node that finds a wrong answer can show it to everyone, and nothing on chain happens to us. This is still the day-one version, where we make the blocks and anyone can check them.
- **Proof that an operator did the work.** A report can still be copied. If operators are ever paid, each should also hash its own key into the fingerprint as it runs, which can't be copied from the block and can be checked by running the answer again.
- **Privacy.** Every question and answer stays public.
- **A true answer.** A check shows the model wrote it, not that it's right.

## Steps

Each needs its own go.

1. **The one-pass check in the engine,** on the processor a layer at a time, and on a card. It's proven by changing words, sampling states and weights and seeing each one caught. Built on 2026-12-17.
2. **`check-answer`**, with `getAnswerProof` and `getBlockHeaders`. Built on 2026-12-17.
3. **`--check-answers`** for nodes that follow, version 3 reports, and the Operators page. Built on 2026-12-21.
4. **The second look,** on a node with several cards. Built on 2026-12-21 (`second_look_idle`, `second_look_busy` under `[lane]`; see [apps/chain/README.md](../apps/chain/README.md#the-model-lane)).

Step 3 doesn't need a graphics card, and can be tested on a local chain with the models already converted.

## Decisions for you

1. **What operators promise.** On a busy chain a node checks a share of the answers and says how many (recommended). The other choice is to keep "every answer", which only someone with a rig like ours could do.
2. **If a wrong answer gets into a block.** While this is a test network: stop, go back to the block before, and say so publicly (recommended). The node has no command for going back yet. Mainnet needs a written rule, since programs may have acted on the answer.
3. **The second look.** Every answer while cards are idle and one in ten when they're busy (recommended), or every answer always, for about half the capacity.

## Where this comes from

Other projects work on the same problem. These are from their own papers and pages, and we haven't tested them.

- [Ambient's Proof of Logits](https://ambient.xyz/docs/learn/proof-of-logits): a validator re-runs one random token of an answer and compares hashes. The page doesn't say what reading the text before that token costs.
- [Verde](https://arxiv.org/abs/2502.19405) (Gensyn): when two parties disagree, find the first operation where they differ and settle only that one. It makes floating-point maths repeatable across cards, which whole numbers give us already.
- [TOPLOC](https://arxiv.org/abs/2501.16007) (Prime Intellect): short fingerprints of a model's inner values, compared within a tolerance because floating-point results vary.
- [Seal, Then Sample](https://arxiv.org/abs/2609.27367): commit to every stretch of layers first, then prove a few picked afterwards. The abstract warns that a choice made from the commitments alone can be ground until it's favourable, which is why the picks here are secret. We have read only the abstract.

A mathematical proof of every answer (a ZK proof) was ruled out for now. Verde's authors put the cost of cryptographic proofs at about four orders of magnitude over running the model.
