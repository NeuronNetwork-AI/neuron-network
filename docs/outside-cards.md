# Outside graphics cards (design draft)

Status: draft, written 2026-12-18. Nothing here is built. It belongs to the model lane ([model-lane.md](model-lane.md)), which says how answers are written and recorded, and it leans on the one-pass check from [checking-answers.md](checking-answers.md). Two things come first: the lane on the live chain, and the card check on our own rig ([llm/engine](../llm/engine/README.md#checking-a-machines-cards)), since the engine has only run on one laptop's card so far. The timings are from that laptop.

## In plain words

Today the node that makes the blocks writes every answer on its own machine. This design lets graphics cards in other machines write answers too: our own rigs first, then cards that other people run at home.

A card somewhere else can't be trusted the way a card in our own machine can. It doesn't need to be. The model's maths uses whole numbers only, so every card that runs a question has to come back with exactly the same answer, byte for byte. An answer from an outside card is checked against that before it goes into a block, and a wrong one is thrown away and written again. There is never a judgement call about whether two answers are close enough.

Three things make this simpler than it sounds:

- **A question is a small, complete job.** What the model writes depends only on the conversation as the Ask left it. A card needs that conversation, a few kilobytes, and the model's file. It needs no copy of the chain.
- **Nothing private leaves the chain.** A question is in a block before any card is given it, so an outside card sees nothing the public can't. The answer is fixed from that moment too: anyone with the model can work it out.
- **The chain's rules don't change.** A block has never said which card wrote an answer, because the bytes are the same whichever one did. Outside cards are a change to the node's software only. Nodes that follow the chain notice nothing, and it can be switched off at any time.

It doesn't change who makes the blocks. Our node still makes every one and decides what goes in.

## What a card's machine runs

```
neuron-node write --for https://neuronnetwork.dev [--cards all] [--data-dir D]
```

A machine that does this is called a writer here, after the card that writes an answer in the engine's own notes. The name is a proposal (decision 5).

- **It calls the node, never the other way round.** A writer asks the node for work over the chain's public address and holds the request open until there is some, as a following node does for blocks. So it works from behind a home router, with no port opened.
- **It has a key of its own,** made on the first start like an operator's (`operator-key.json`). Everything it sends is signed with it: who it is, each request for work, each answer. The node checks the signature before it reads anything else, as it does for a model's upload.
- **It gets the models from the chain.** Each file is downloaded once and has to match the hash the chain holds for it, as for a following node. Qwen3-4B is 4 GB.
- **It proves its cards before it offers them.** The engine's own check (`neuron-llm lane --check`) runs on every card at the start, and a card that fails isn't offered.
- **It takes work when a card is free,** up to 16 questions for a card, the engine's batch. Nobody has to guess how fast a writer is: a slow one simply asks less often.
- **It keeps each conversation's working memory,** as the node does today, so a follow-up question reads only the new words. The node offers a conversation's next question to the writer that wrote its last answer first.

What the machine needs: Linux with Vulkan, or a Mac, and a card with 64-bit integers in its shaders. For Qwen3-4B a card with 8 GB should be enough, which hasn't been measured on a real card. NVIDIA cards have those integers under Vulkan. AMD cards haven't run the engine yet. Today it also means building from the source, so a packaged download has to come before strangers are asked to run this.

## How a request goes

```mermaid
sequenceDiagram
  participant A as Asker
  participant N as Our node
  participant W as A writer
  participant C as One of our cards
  A->>N: Ask, in block N
  W->>N: any work? (the writer calls the node)
  N-->>W: the conversation as it waits
  W-->>N: words as they are written
  N-->>A: the words, marked as not on chain yet
  W->>N: the answer, signed
  N->>C: is this what the model writes?
  C-->>N: yes, or the first word that differs
  N-->>A: the answer, in block N+k
```

1. **Ask.** As today: the transaction lands in a block and the conversation waits.
2. **Hand out.** The node's queue gives the request to a writer that asked for work and holds the model. The job is the conversation's account as it waits and nothing else. It has a time limit worked out from its size.
3. **Write.** The writer's card writes the answer and sends it back: the words, how it ended, where the sampling stood and the work fingerprint. This is the same record a block holds.
4. **Check.** The answer isn't believed yet. How it is checked is the next section.
5. **Record.** A checked answer goes to the next block in the order the Asks landed, exactly as one from the node's own card does.

A writer that goes quiet loses the job when its time is up, and the job goes to another card. At worst a request waits out its time (3,000 blocks unless the chain's rules say otherwise), expires and is refunded, as it does today when no card can run it.

## Checking an outside answer

An answer in a block can't be taken back, and every node that runs the block again has to get the same bytes. So a wrong answer must be caught before the block. There are three ways to do that, and they cost very different amounts.

| | How | What it costs | What it catches |
|---|---|---|---|
| **Read it again** | One of our own cards reads the finished answer in one pass | 2.2 s for a short answer on the laptop's card. On a busy card, about 85% of what writing it took | Everything |
| **Write it twice** | Two writers that aren't the same operator get the same job. Neither sees the other's answer, and the two must be equal | Half of the outside cards' work | A card's chance faults. Not two writers working together, and not the same bug on both |
| **Read some again** | Our cards read a share of answers picked in secret | That share of the first row | A cheat, sooner or later. One wrong answer may get through |

**Why outside cards write twice, and don't check each other.** A card asked "is this answer right?" can say yes without doing the work. A card asked to write can't make up the fingerprint, which covers the numbers under every word, without running the model. So only our own cards are asked to read an answer again. Outside cards are only ever asked to write.

**Two writes catch a card's chance faults.** The risk we expect most is a consumer card that adds wrong now and then, from heat or failing memory. Two cards making the same chance mistake on the same word doesn't happen. Two writes miss two other things:

- **The same bug on both cards.** A driver that works a product out wrong does it the same way on every card of that make. So a pair is drawn from two different makes of card where it can be, and the card check at the start and the test questions are there to find such a bug before any real work.
- **One person running both cards** and sending the same wrong answer from each.

The secret share covers both, and the second is also why the first writers are invited.

**When two answers differ,** one of our cards reads them. That shows which writer is wrong, or that both are, and the right answer is the one recorded.

**A wrong answer puts a writer out.** With whole numbers there is no innocent near miss: a wrong answer means broken hardware, a broken build or a lie. The key stops getting work at the first one. Its other answers that aren't in a block yet are read again before they are used. The operator can run the card check and ask to come back.

### What outside cards add

Counted in cards' worth of answers, for ten outside cards as fast as the laptop's. On that card, 16 answers of 200 words took 40.5 seconds to write and 34.5 to read again.

| How outside answers are checked | Answers added | Our cards spent checking | Gain |
|---|---|---|---|
| Every one read again on our cards | 10 | 8.5 | 1.5 |
| Written twice, and we read 1 in 10 again | 5 | 0.4 | 4.6 |

So reading everything again proves the plumbing and adds almost nothing, and writing twice is where the gain is. While our own cards have nothing to do, reading costs only power. Outside cards matter when ours are busy, and that is when reading costs the most. Real cards haven't been measured.

## Our own rigs go first

The engine spreads work over the cards in one machine and no further. Our rigs are several machines, so they need this before anyone else does, and a rig is the safest first writer:

- Each rig runs `neuron-node write` against the node, with a key the node's settings name as ours.
- Our keys are the only ones asked to read answers again.
- Their own answers get the second look from [checking-answers.md](checking-answers.md#3-a-second-look-before-the-block). What is recommended there is every answer while cards are idle and one in ten when all are busy.
- The software treats a rig like any outside machine from the first day: signed, timed, and put out when wrong. Opening it to others then needs no new design.

**The node no longer has to sit beside the cards.** A rig calls out to the node, so the node can stay on a hosted server while the rigs are wherever the cards are. That bears on the open hosting question in [model-lane.md](model-lane.md) (decision 4). One cost to weigh: a node runs the answers since its last snapshot again when it restarts, and without a card it would do that on its processor or take its own record as written. This hasn't been tried.

## What can go wrong

| | What happens | What deals with it |
|---|---|---|
| A faulty card | An answer comes out different now and then | The check before the block. The key is out at the first one |
| A lazy writer | It runs a smaller model, or sends made-up words | The first answer checked |
| One person, two keys | A pair agrees with itself | The secret share. An invited list at first |
| A writer that takes work and sits on it | Answers come late | The time limit. The job goes to another card, and that writer is offered less |
| Many made-up writers | The node spends its time on greetings | Signatures before anything is read, a list of keys, limits for each key |
| Wrong words on the reader's screen | A reader sees words that are then replaced | They are marked as not on chain, as today. For a new writer they can be held until checked (decision 2) |
| A build that doesn't match | Answers differ on every question | The card check at the start, test questions, then the first check |
| We hand out a made-up job | A writer's work is wasted | Nothing yet. Once writing is paid for, a job has to carry what `check-answer` checks, so a writer can see the chain asked |

## Settings

Proposed, on the node. Off unless the section is there:

```toml
[lane.writers]
ours = ["…"]         # our own rigs' keys: they also read answers again
keys = ["…", "…"]    # the outside keys that may take work
check = "all"        # all: every outside answer is read again. twice: two writers, and a share read again
share = "1/10"       # the share read again when check = "twice"
hold_words = false   # true: an outside writer's words reach the reader only once checked
```

New routes sit under `/work` on the address the chain is read from, and the story's driver passes them on as it does `/sync`. The node keeps a public log of what each key did (answers written, late, wrong), like the operators' log. Before a new key gets real work it writes a few test questions that one of our cards has already answered.

## What this doesn't give

- **More block makers.** We make every block. Outside cards add room for more answers and change nothing about who runs the chain.
- **A record of who wrote what.** A block doesn't name the writer. Naming one would change what a block holds, so it needs a chain upgrade.
- **Pay.** Nothing is paid for writing answers. Whether that changes, and how, is a separate decision.
- **Privacy.** Every question and answer is public, as it is today.
- **Protection from us.** The node can still leave a request unanswered. It expires and is refunded, as today.

## Steps

Each needs its own go.

1. **The writer, on one laptop.** `neuron-node write`, the node's queue handing work to writers beside its own cards, and every outside answer read again before the block. Tested on a local chain with two writers, one on the processor and one on the card: a writer stopped in the middle of a job, one that is late, and one built to change a word, which has to be caught and put out. No chain rule changes.
2. **Our rigs.** The same on the rig's machines against a test chain, with real cards measured and the second look for our own keys. It waits on the card check passing on the rig.
3. **Invited writers on the live testnet.** A short list of keys, test questions first, every answer read again, a public list of what each key wrote. It waits on the lane being live, a packaged download, and a deploy.
4. **Writing twice.** Pairs and the secret share, which is where outside cards add real room. It waits on a written rule for a wrong answer in a block (decision 2 of [checking-answers.md](checking-answers.md)), because this is the first step where one could get through.
5. **Pay and deposits.** A design of its own.

## Decisions for you

1. **Who joins first.** A short invited list (recommended), or anyone from the first day.
2. **What a reader sees while an outside card writes.** The words as they come, marked as not on chain, for invited writers (recommended), or nothing until the answer is checked.
3. **A wrong answer.** Out at the first one, until the operator runs the card check and asks back (recommended), or a number of chances.
4. **Pay.** Nothing at first, as for operators (recommended). When, and in what, is a separate decision.
5. **The name.** "Writer" for the machine and `neuron-node write` for the command. The person stays an operator.
