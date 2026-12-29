# Checking answers

Every answer a model writes on Neuron Network can be checked by anyone, on an ordinary laptop, against the chain's record on Solana. This design is how: one answer checked completely, nodes that check a secret share of all answers, a second card that reads each answer before its block, and a level each app picks for its own answers. It belongs to the model lane ([model-lane.md](model-lane.md)), which says how answers are written and recorded.

Status: written 2026-12-17. Steps 1 to 4 and the levels are built: the one-pass check in the engine ([packages/model/engine](../packages/model/engine/README.md#checking-an-answer-in-one-pass)), the `check-answer` command ([rollup](../apps/chain/README.md#checking-one-answer)), `--check-answers` for nodes that follow, the second look and the levels. Checking one layer comes later. The timings marked "measured" are from one laptop.

## In plain words

When you ask a model on Neuron Network a question, the answer is recorded in a block. A node that checks the chain can write every answer again and compare. That works while there are few answers. With 30 graphics cards writing at once, a checker would need about 30 cards too, and "anyone can check" would stop being true.

This design keeps it true in two ways:

- **Anyone can check any one answer completely, on an ordinary laptop.** The engine checks a Qwen3-4B answer of 200 words to a question of 100 in about 2.5 seconds, with no graphics card and 0.6 GB of working memory.
- **A node checks as many answers as its computer can keep up with,** picked in secret. Whoever makes the blocks has no way to know which ones will be looked at, so every answer has to be right.

It also has a second card check answers before they go into a block, so that a card that adds wrong doesn't put a wrong answer on chain for good.

None of this changes the chain's rules.

## What can go wrong

| | What happens | Who should catch it |
|---|---|---|
| A faulty card | It adds wrong now and then, and an answer comes out different | The node that makes the blocks, before the block |
| A cheaper model | The block maker runs a smaller model and says it was the big one. Nearly every answer is wrong | Any node that checks a few |
| One changed answer | The block maker alters what one person was told | That person, or a node that happens to pick it |
| An answer never given | A request is ignored | Already handled: it expires on chain and the fee goes back |

The model's maths uses whole numbers, so everyone who runs an answer again gets the same bytes. There is never a judgement call about whether two results are close enough.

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

- **Nodes pick a share too.** One pass is nearly five times quicker than writing a single answer, but a busy card writes 16 at once, and against that it saves a sixth. To keep up with 30 cards, a node checks a share.
- **The model doesn't have to fit in memory.** The whole text goes through layer 1, then all of it through layer 2, so a checker loads one layer, uses it and drops it. It needs 0.55 to 0.58 GB of its own memory for a model of 4 GB. With the whole model loaded, the short answer takes 1.8 seconds.

The model was already in the laptop's file cache for these runs. The first check after a restart also waits for 4 GB to come off the disk. A computer with little memory reads it each time, which these timings leave out.

For a 32 billion parameter model, about eight times the work, the same laptop should take around 17 seconds for the short answer and 2 to 3 minutes for the long one. It would need 32 GB of disk and 1 to 2 GB of memory. These are estimates.

## 1. Check one answer

Built on 2026-12-17.

```
neuron-node check-answer --from https://neuronnetwork.dev --chain-id 1 <conversation> [<slot>]
```

The live chain has had the model lane since block 4,047,724 (2026-12-18), so this runs against that address.

It fetches the model once, reads the answer through it, and says whether the model writes that answer. No copy of the chain is needed. It also has to show that this is the answer the chain recorded, since a server can send any text. So it checks a line of hashes that ends on Solana:

| What | How it is shown |
|---|---|
| The answer is in block B | Its path to the block's `laneRoot` |
| What was asked, of which model, with which sampling | The conversation's account as it waited, with its path to the state root of block B − 1 |
| Which file is the model | Its fingerprint, in the model's account in that same state. A model added later has an address made from its file's hash |
| Block B is part of the chain on Solana | The headers from B − 1 to the next checkpoint, each naming the one before by its hash. The checkpoint is read from Solana itself |

The conversation has to be shown from before the answer. Once the answer is in, the account no longer says how long the answer could be, or where the sampling stood when it began. So a node makes this proof as it makes the block, and keeps it.

Measured with Qwen3-4B on the laptop, on a local chain: 26 seconds the first time, with fetching the 4 GB file from a node on the same laptop, and under 4 seconds after that. About 1.5 seconds of those go on hashing the file, which is done every time.

Good to know:

- **A day.** A node keeps these proofs for 216,000 blocks, about a day (`[lane] proof_slots`). After a restart it has those of the blocks it ran again. The command reads the proof from a node and doesn't save it, so check an answer within that day.
- **Old answers cost headers.** Solana lists a chain's newest eight checkpoints, so the headers have to reach one of those. That is about 3 MB for an answer an hour old and 75 MB for one a day old.
- **A new answer waits for its checkpoint.** At one every 150 blocks that is up to a minute. Until then the check says the answer is right and that its checkpoint on Solana is to come (exit code 3).
- **Which chain.** Anyone can register a chain on the settlement program. `--chain-id` says which one is meant.

## 2. Nodes that check what they can

`neuron-node follow` gets `--check-answers`:

| Value | What the node does |
|---|---|
| `auto` (the new default) | every answer while it keeps up, otherwise as many as it can |
| `all` | every answer, or it falls behind (the behaviour before this setting) |
| `1/20` | one in twenty |
| `none` | takes answers as recorded (the same as `--trust-answers`) |

Whatever the setting, the node runs every transaction of every block and compares every state root.

**What it picks.** The node makes a secret when it starts and keeps it to itself. It picks a conversation when `sha256(secret ‖ conversation)` falls under a threshold that moves with how far behind it is. Nothing about the choice is public, so whoever makes the blocks can't steer around it. A choice worked out from public data, such as the block's hash, could be gamed by the block maker, by making a block again until the wrong answer went unpicked.

**Whole conversations.** One pass over a finished conversation checks every answer in it. The node waits until a picked conversation has been quiet for ten minutes, or for an hour at most, then checks all of it at once. Closing a conversation doesn't cut the wait short. A conversation of ten turns costs one pass over its final text, not ten growing ones. A Rewind starts a new branch, and each branch is a pass.

**What the node holds, and what it loses.** A picked answer is held in memory with its question until its pass. The node holds at most 128 MB of words: past that it runs the oldest conversation at once. Questions that grow from one another in a conversation are held once, so a long conversation costs its final text, not each step of it. When the share is every answer (`all`, or `auto` while the node keeps up) nothing is held and each answer is run as its block comes. What is held is saved beside each snapshot the node writes, including the one it writes when asked to stop, so a stop runs none of it and is over as soon as the snapshot is written, well inside a host's shutdown grace. A restart, after a stop, a crash or a kill, takes back what was held at the snapshot it starts from, and replays the blocks after it with a new secret, so it picks again from those. What it takes back or picks again from blocks it had already been through is checked when due and counted once in its reports. The file tells whoever reads it which conversations were picked. It stays in the operator's data dir and nothing sends it anywhere: a writer would have to read that machine's disk.

**Keeping the choice secret.** A writer who could see which of their conversations a node ran could write honestly in those. The node's report says how many answers it ran, and the time a conversation is run would give it away, so two things blur it. Each held conversation waits a random extra time of up to ten minutes, drawn from the node's secret, so the pass comes between ten and twenty minutes after the last word, closed or not: a writer who closes a conversation learns nothing from when it is run. And a report that says `picked` gives `run` rounded down to a multiple of a twentieth of the answers seen (at least 10), and counts each conversation's pass for at most a tenth of that step (a two-hundredth of the answers seen, at least 1), however many answers it held. So one conversation's pass, even a long one while few answers have been seen, rarely moves it, and `run` can be lower than what was run but never higher. `seen` and, for `all` and `none`, `run` are exact, because nothing about them is secret. A writer who makes many conversations at once and watches the reports for a long time learns something about the share, and nothing about which of their own were run.

**When one is wrong.** The node stops, as it does at any difference, and its report names the answer and the first word that differs. Anyone can then run `check-answer` on that one answer and see for themselves within seconds. Nobody has to take the reporter's word for it, or the block maker's.

**Reports** say how many answers the node has seen and how many it ran:

```
"answers": { "mode": "picked", "from": 120400, "seen": 81200, "run": 4060 }
```

The Operators page shows that as "checked 1 in 20 answers". Its lead says an operator's node runs every block again and checks as many of the language model's answers as it can, and each row says how many it checked.

### What a report may hold

A report is public, so it holds only addresses, hashes, numbers, days and codes from a fixed list. No field takes text made on the operator's computer, because an error message can hold a folder's path, and with it a user name. The whole message is in the node's own log.

A report has `day`, the day it is for, and `since`, the day the copy started. When something is wrong it also has one of these two:

```
"disagrees": { "slot": 1201, "parts": [{ "what": "answer", "index": 0, "conversation": "…", "requestSlot": 1190, "at": 2, "recorded": 17, "ran": 16 }] }
"fault": { "reason": "model-file", "model": "…" }
```

**A block that differs** comes with up to eight parts. A part is about an answer (`answer`, `not-asked`, `not-an-answer`), a hash with both values (`state-root`, `checkpoint`), a transaction by its place in the block (`transaction`), or only says what differs (`blockhash`, `parent-blockhash`, `time`, `work`, `unreadable`, `order`). In an answer, `at` is the position of the first word that differs, and `recorded` and `ran` are the two words as token numbers.

**A fault on the computer** says nothing about the block, so the block isn't counted as different. The node says so in its report of the day, tries again after 30 seconds and then less and less often, up to every 5 minutes, and goes on where it was once it can check again. An answer picked for later goes back among those waiting. The reasons are:

| `reason` | What happened |
|---|---|
| `model-file` | The model's file can't be read |
| `model-refused` | The file is there, and this program doesn't load it as a model |
| `no-card` | No card, or the processor, could start the model |
| `engine` | The engine failed while it ran the model |

`model-refused` is a fault here even when the file is the one the chain names: the chain wrote an answer with that model, so it does load elsewhere. Too little memory has no reason of its own. A model that doesn't fit has its answers taken as recorded, and the report says so. An answer that no engine could have written (it ended in a way no answer does, or it doesn't fit its conversation) is a block that differs.

### What a report shows of its operator's day

Many checking machines are home computers. If anyone could see when one reported, they could see when its owner's computer is on. So everything public about a checking machine goes by whole days, in UTC.

- **One report a day.** Leaving out the time isn't enough. Blocks come several a second, so the newest block a machine has reached tells the time, and so do its counts of answers. A report is therefore about the last block of the day before, with every number as it was at that block. A machine that was off at midnight runs the blocks it missed and signs the same report as one that was on. The server writes down each day's last block as the day turns, because its node drops blocks within hours, and compares every report of the day with that. If it was down at midnight for longer than its node keeps blocks, it turns that day's reports down and takes the next day's.
- **Shown once the day is over.** The server holds a day's reports back until the next day begins, then adds them to the public log in the order of their keys. Reading the log every minute doesn't show which machine reported when. The server doesn't write down when a report arrived.
- **Thirty days.** Then a report is deleted from the log, and the list goes by what is left.
- **A block that differs is public at once,** because everyone needs to know. That report does show that the machine was on just then.
- **A new machine shows as Pending** from its first report, so its owner can see that it works. That shows once, on its first day, that it was on.
- **The block a copy began at (`from`) shows to within minutes when it was first started.** It is the same in every report after that, and says nothing about later days.

Everyone can still work out the list from the log and check each signature. A copy of the log made earlier still holds what was in it then.

A `neuron-node` older than 0.2.0 signs the second it reported. Its reports can't be shown without that time, so the log holds a line in the server's own words (`told`) for each of its days, with no signature. The server's older log, which holds times, was turned into such lines and is never sent. Where each day ended in it is worked out from the reports on both sides of midnight, so matching reports of its very first day aren't carried over. It is deleted once its last report is more than 30 days old.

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

One laptop that did nothing else could check about 35,000 short answers a day. At 800,000 answers a day, the estimate for 30 cards at the laptop's speed, that is about 1 in 23. Faster cards would write more, and the same laptop would cover a smaller share.

## 3. A second look before the block

An answer in a block can't be taken back, and a consumer graphics card can make a mistake without noticing. So an answer is checked on a different card from the one that wrote it before it is handed to the block.

- **While cards are idle,** every answer is checked. It costs nothing but power, and adds about 2 seconds to a short answer on the laptop's card.
- **When every card is busy,** one in ten. Checking all of them would cut what the rig can write to a little over half.
- **If one is wrong,** it is never recorded. The request runs again, the card that wrote it is taken out, and its other finished answers are checked before they are used.

This needs a node that runs several cards, which it can ("Several cards" in [apps/chain/README.md](../apps/chain/README.md#the-model-lane)).

## 4. Levels: the app chooses

Built on 2026-12-21, and off on the live chain. An app's builder picks a level once, the app puts it on every conversation it opens, and the conversation keeps it on the chain.

- **Level 0:** the answer is used as the card that wrote it sent it, except for a secret random share that the node reads again first (the draw of the second look, so no machine can tell which).
- **Level 1:** a card other than the writer reads it again, every time, before a block holds it: another operator's machine when there is one, and this node's own card otherwise. The writer is never given its own answer to read, and neither is another machine linked to the same wallet. For the first half of the wait it is kept for a machine with another make of card, when one that holds the model is there, because a driver that works a product out wrong does it on every card of that make. Then any other owner's machine may read it. What a machine says of its cards isn't proof, so only one with 100 right answers and none wrong gets this first pick. Otherwise somebody could name a rare make to be handed another wallet's answers. When the writer is the one card that works, as on a node with one card, the answer waits a bounded time for a machine and is then read again on the card that wrote it, as a last resort. The log and `getLaneQueue` (`readOnWritersCard`) mark that as read on the writer's card, which doesn't count as a second check.
- **No level:** level 1 from the levels slot on. Before it, and on a chain without levels, a lending machine's answers got that anyway and the node's own cards' answers keep the second look's shares.

A wrong answer found at either level is never recorded, the request is written again elsewhere, and the writer loses a chance. The rule starts from a set slot (`[upgrades] answer_levels`), and a chain replays as before until then ([apps/chain/README.md](../apps/chain/README.md#levels-how-many-times-an-apps-answers-are-checked)).

## Later: checking one layer

A model that doesn't fit on a checker's disk, or a check in a phone or a browser, needs something smaller. Each answer could also commit to the numbers passed from every layer to the next. A checker would then take a single layer, download what went into it, and see whether the committed output comes out.

Measured with test code on the laptop's processor for Qwen3-4B, the layer check took 0.04 seconds for 300 words, with a 3.1 MB download and 101 MB of the model.

It comes after the first version, for three reasons:

- It changes what a block records, so it needs a chain upgrade.
- The numbers between layers come to 114 MB for a 300-word answer, too much to keep. A node would run the answer again to serve them, so light checkers would cost the network work.
- To bound that cost, everyone would check the same few layers. They'd have to be chosen after the block by something the block maker doesn't control, such as the hash of a later Solana block.

A dispute settled by a program on Solana would need the same commitments, taken further down to single products. That belongs with fraud proofs, which are next.

Running one position by itself needs these commitments too ([work fingerprint](model-lane.md#work-fingerprint)). Without them, one position needs the working memory of every position before it, so checking it means reading the text up to there.

## What a check shows

- **A wrong answer, to everyone.** A node that finds one names it, and anyone can confirm it with `check-answer` within seconds. Fraud proofs, which settle such a dispute on Solana, are next.
- **Which key signed a report.** The values in a report are public, so a report can be copied. When operators are paid, the design has each one hash its own key into the fingerprint as it runs, which can't be copied from the block and can be checked by running the answer again.
- **What the model wrote.** A check shows that the model wrote the answer. Whether the answer is true is a question for the model.

Questions and answers on the model lane are public, which is what lets anyone check them. Private mode, where approved machines answer a question off the chain and the chain records its fingerprint, is rolling out.

## Steps

1. **The one-pass check in the engine,** on the processor a layer at a time, and on a card. It's proven by changing words, sampling states and weights and seeing each one caught. Built on 2026-12-17.
2. **`check-answer`**, with `getAnswerProof` and `getBlockHeaders`. Built on 2026-12-17.
3. **`--check-answers`** for nodes that follow, version 3 reports, and the Operators page. Built on 2026-12-21.
4. **The second look,** on a node with several cards. Built on 2026-12-21 (`second_look_idle`, `second_look_busy` under `[lane]`; see [apps/chain/README.md](../apps/chain/README.md#the-model-lane)).

Step 3 doesn't need a graphics card, and can be tested on a local chain with the models already converted.

## Choices

1. **What operators promise.** On a busy chain a node checks a share of the answers and says how many (`auto`, the default). Checking every answer (`all`) takes a machine with as many cards as the writers have.
2. **A wrong answer in a block.** A written rule for it comes before mainnet, since programs may have acted on the answer.
3. **The second look.** Every answer while cards are idle and one in ten when they're busy (the defaults), or every answer always, for about half the capacity.
