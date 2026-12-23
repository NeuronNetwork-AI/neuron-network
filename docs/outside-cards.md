# Outside graphics cards (design)

Status: written 2026-12-18. Step 1 was built the same day and has run on one laptop only ([what it has and what it leaves out](#steps)). Nothing after it is built, and nothing is on the live chain. The decisions at the end were made the same day. It belongs to the model lane ([model-lane.md](model-lane.md)), which says how answers are written and recorded, and it leans on the one-pass check from [checking-answers.md](checking-answers.md). Two things come first: the lane on the live chain, and the card check on our own rig ([packages/model/engine](../packages/model/engine/README.md#checking-a-machines-cards)), since the engine has only run on one laptop's card so far. The timings are from that laptop.

## In plain words

Today the node that makes the blocks writes every answer on its own machine. This design lets graphics cards in other machines write answers too: our own rigs first, then cards that operators run at home.

An operator is someone who runs a node of their own. Today an operator's node follows the chain and runs every block again ([apps/chain/README.md](../apps/chain/README.md#following-a-chain)). With this design it gets a second job, writing answers on its cards. It is the same person, the same key and the same Operators page. An operator can do either job or both.

A card somewhere else can't be trusted the way a card in our own machine can. It doesn't need to be. The model's maths uses whole numbers only, so every card that runs a question has to come back with exactly the same answer, byte for byte. An answer from an outside card is checked against that before it goes into a block, and a wrong one is thrown away and written again. There is never a judgement call about whether two answers are close enough.

Three things make this simpler than it sounds:

- **A question is a small, complete job.** What the model writes depends only on the conversation as the Ask left it. A card needs that conversation, a few kilobytes, and the model's file. It needs no copy of the chain.
- **Nothing private leaves the chain.** A question is in a block before any card is given it, so an outside card sees nothing the public can't. The answer is fixed from that moment too: anyone with the model can work it out.
- **The chain's rules don't change.** A block has never said which card wrote an answer, because the bytes are the same whichever one did. Outside cards are a change to the node's software only. Nodes that follow the chain notice nothing, and it can be switched off at any time.

It doesn't change who makes the blocks. Our node still makes every one and decides what goes in. That is also why these machines aren't called validators: they write answers, and they have no say over which blocks the chain accepts.

## What an operator's machine runs

```
neuron-node write --for https://neuronnetwork.dev --data-dir D [--cards all]
```

- **It calls the node, never the other way round.** The machine asks the node for work over the chain's public address and holds the request open until there is some, as a following node does for blocks. So it works from behind a home router, with no port opened.
- **It uses the operator's key,** the one a following node makes on its first start (`operator-key.json`). Everything it sends is signed with it: who it is, each request for work, each answer. The node checks the signature before it reads anything else, as it does for a model's upload.
- **It gets the models from the chain.** Each file is downloaded once and has to match the hash the chain holds for it, as for a following node. Qwen3-4B is 4 GB.
- **It proves its cards before it offers them.** The engine's own check (`neuron-llm lane --check`) runs on every card at the start, and a card that fails isn't offered. A card that crashes or stops responding during the check counts as failed. If none passes, the machine stops and asks for no work.
- **It takes work when a card is free,** up to 16 questions for a card, the engine's batch. Nobody has to guess how fast a machine is: a slow one simply asks less often.
- **It keeps each conversation's working memory,** as the node does today, so a follow-up question reads only the new words. The node offers a conversation's next question first to the operator's key that wrote its last answer. Anyone else, the node's own cards included, is held off for `follow_ms` (2 seconds unless set) from the first time the question is held, and after that anyone takes it. The wait doesn't apply to a first question, to a writer whose key is out, or to a writer whose latest call doesn't name the question's model. The node remembers the last writer of up to 4,096 conversations, the oldest dropped first, and nothing survives a restart.
- **It gets readers' chats first, and the story never.** The node's own cards keep the conversations of the owners in `keep_owners`, the live story's. Every other conversation, such as a reader's chat, waits up to `follow_ms` for a machine that hosts its model before the node's cards write it, and goes to the node's cards at once when a machine that took it runs late. Reading other machines' answers again goes to the machines first too, for `check_wait_ms`.

What the machine needs: Linux with Vulkan, or a Mac, and a card with 64-bit integers in its shaders. For Qwen3-4B a card with 8 GB should be enough, which hasn't been measured on a real card. NVIDIA cards have those integers under Vulkan. AMD cards haven't run the engine yet. Today it also means building from the source, so a packaged download has to come before people outside the team are asked to run this.

## How a request goes

```mermaid
sequenceDiagram
  participant A as Asker
  participant N as Our node
  participant O as An operator's card
  participant C as One of our cards
  A->>N: Ask, in block N
  O->>N: any work? (the operator's machine calls the node)
  N-->>O: the conversation as it waits
  O-->>N: words as they are written
  N-->>A: the words, marked as not on chain yet
  O->>N: the answer, signed
  N->>C: is this what the model writes?
  C-->>N: yes, or the first word that differs
  N-->>A: the answer, in block N+k
```

1. **Ask.** As today: the transaction lands in a block and the conversation waits.
2. **Hand out.** The node's queue gives the request to an operator's machine that asked for work and holds the model. The job is the conversation's account as it waits and nothing else. It has a time limit worked out from its size.
3. **Write.** The card writes the answer and the machine sends it back: the words, how it ended, where the sampling stood and the work fingerprint. This is the same record a block holds. The asker sees the words as they come, marked as not on chain yet, as today (decision 2).
4. **Check.** The answer isn't believed yet. How it is checked is the next section.
5. **Record.** A checked answer goes to the next block in the order the Asks landed, exactly as one from the node's own card does.

A machine that goes quiet loses the job when its time is up, and the job goes to another card. At worst a request waits out its time (3,000 blocks unless the chain's rules say otherwise), expires and is refunded, as it does today when no card can run it.

## Checking an outside answer

An answer in a block can't be taken back, and every node that runs the block again has to get the same bytes. So a wrong answer must be caught before the block. There are three ways to do that, and they cost very different amounts.

| | How | What it costs | What it catches |
|---|---|---|---|
| **Read it again** | One of our own cards reads the finished answer in one pass | 2.2 s for a short answer on the laptop's card. On a busy card, about 85% of what writing it took | Everything |
| **Write it twice** | Two different operators get the same job. Neither sees the other's answer, and the two must be equal | Half of the outside cards' work | A card's chance faults. Not two operators working together, and not the same bug on both |
| **Read some again** | Our cards read a share of answers picked in secret | That share of the first row | A cheat, sooner or later. One wrong answer may get through |

**Why outside cards write twice, and don't check each other.** A card asked "is this answer right?" can say yes without doing the work. A card asked to write can't make up the fingerprint, which covers the numbers under every word, without running the model. So only our own cards are asked to read an answer again. Outside cards are only ever asked to write.

**An answer can't be copied the way a report can.** An operator's report repeats values that are public as soon as the block is, so it shows who signed it and not that the work was done. An answer is asked for before any block holds it. The only ways to have it are to run the model or to get it from someone who did.

**Two writes catch a card's chance faults.** The risk we expect most is a consumer card that adds wrong now and then, from heat or failing memory. Two cards making the same chance mistake on the same word doesn't happen. Two writes miss two other things:

- **The same bug on both cards.** A driver that works a product out wrong does it the same way on every card of that make. So a pair is drawn from two different makes of card where it can be, and the card check at the start and the test questions are there to find such a bug before any real work.
- **One person running both cards** and sending the same wrong answer from each.

The secret share covers both, and the second is also why the first operators are invited (decision 1).

**When two answers differ,** one of our cards reads them. That shows which operator's card is wrong, or that both are, and the right answer is the one recorded.

**Three wrong answers put an operator out** (decision 3). With whole numbers there is no near miss: a wrong answer means broken hardware, a broken build or a lie. It is never recorded, whichever chance it is.

- **After a wrong answer** the key keeps getting work, and every answer it sends is read again on our cards until a hundred in a row are right. Its answers that aren't in a block yet are read again before they are used.
- **At the third** the key stops getting work. The operator can run the card check and ask to come back.

### What outside cards add

Counted in cards' worth of answers, for ten outside cards as fast as the laptop's. On that card, 16 answers of 200 words took 40.5 seconds to write and 34.5 to read again.

| How outside answers are checked | Answers added | Our cards spent checking | Gain |
|---|---|---|---|
| Every one read again on our cards | 10 | 8.5 | 1.5 |
| Written twice, and we read 1 in 10 again | 5 | 0.4 | 4.6 |

So reading everything again proves the plumbing and adds almost nothing, and writing twice is where the gain is. While our own cards have nothing to do, reading costs only power. Outside cards matter when ours are busy, and that is when reading costs the most. Real cards haven't been measured.

## Our own rigs go first

The engine spreads work over the cards in one machine and no further. Our rigs are several machines, so they need this before anyone else does, and a rig is the safest first machine to try it on:

- Each rig runs `neuron-node write` against the node, with a key the node's settings name as ours.
- Our keys are the only ones asked to read answers again.
- Their own answers get the second look from [checking-answers.md](checking-answers.md#3-a-second-look-before-the-block). What is recommended there is every answer while cards are idle and one in ten when all are busy.
- The software treats a rig like any operator's machine from the first day: signed, timed, and watched when wrong. Opening it to others then needs no new design.

**The node no longer has to sit beside the cards.** A rig calls out to the node, so the node can stay on a hosted server while the rigs are wherever the cards are. That bears on the open hosting question in [model-lane.md](model-lane.md) (decision 4). One cost to weigh: a node runs the answers since its last snapshot again when it restarts, and without a card it would do that on its processor or take its own record as written. This hasn't been tried.

## What can go wrong

| | What happens | What deals with it |
|---|---|---|
| A faulty card | An answer comes out different now and then | The check before the block. The key is watched after the first and out at the third |
| A lazy operator | The machine runs a smaller model, or sends made-up words | The first answers checked, three of them at most |
| One person, two keys | A pair agrees with itself | The secret share. An invited list at first |
| A machine that takes work and sits on it | Answers come late | The time limit. The job goes to another card, and that operator is offered less |
| Many made-up operators | The node spends its time on greetings | Signatures before anything is read, a list of keys, limits for each key |
| Wrong words on the reader's screen | A reader sees words that are then replaced | They are marked as not on chain, as today. They can be held until checked for a key that is being watched |
| A build that doesn't match | Answers differ on every question | The card check at the start, test questions, then the first checks |
| We hand out a made-up job | An operator's work is wasted | Nothing yet. Once writing is paid for, a job has to carry what `check-answer` checks, so an operator can see the chain asked |

## Settings

On the node. Off unless the section is there. Step 1 has these ([apps/chain/README.md](../apps/chain/README.md#answers-written-on-other-machines)):

```toml
[lane.outside]
keys = ["…", "…"]    # the first list of invited operators' keys. The node then keeps its own, in its data dir
invite_key = "…"     # the key whose signature adds keys to that list or takes them off it, with no restart
gate_key = "…"       # the key whose signature says which wallets pass the site's gate for lending: it never takes work
open = false         # true: any key may take work, and the list isn't looked at
chances = 3          # wrong answers before a key stops getting work
write_here = true    # false: the node's own cards only read operators' answers again
job_ms = 30000       # a machine's time for a request: this much,
word_ms = 500        # and this much more for each word it may read or write
follow_ms = 2000     # how long a conversation's next question waits for whoever wrote its last answer
late_cut_pct = 25    # the share a machine loses for each request it ran out of time with, until made up for
late_floor_pct = 10  # the least share it is ever given
late_recover = 2     # answers in time that make up for one such request
```

Proposed for the later steps:

```toml
ours = ["…"]         # our own rigs' keys: they also read answers again
check = "all"        # all: every outside answer is read again. twice: two operators, and a share read again
share = "1/10"       # the share read again when check = "twice"
hold_words = false   # true: an outside card's words reach the reader only once checked
```

The routes sit under `/sync/work` on the address the chain is read from, beside the rest of what another machine asks a chain's node for. The story's driver passes them on to its node and lists the keys in `LANE_OPERATORS` ([apps/terminal/deploy/README.md](../apps/terminal/deploy/README.md#answers-written-on-other-machines)). What each key did (answers written, late, wrong) is kept in a file beside the chain's data. It is meant to go into the operators' public log, with the Operators page showing it beside what the operator's node has checked. Before a new key gets real work it is to write a few test questions that one of our cards has already answered.

## Linking a machine to a wallet

Someone who lends a card can link the machine to their wallet and be let in without the team. This is for the test network only.

- **The link.** On the Operators page the owner connects a wallet, enters the machine's address and signs words that name the wallet, the machine, the chain and the time. The machine runs `neuron-node link` with that signature and signs the call with its own key. The node takes the link only when both signatures are good, the time is within five minutes of its clock, and the link is later than the machine's last one, so a captured link can't point a machine back at an old wallet. Signing costs nothing and moves no funds. The links are kept in `lane-links.json` in the node's data dir.
- **Letting in.** A linked machine asks to join once its cards pass their check, as before. When its wallet passes the gate, the node lists it by itself, once. The card check runs on the lender's own machine, so it is the lender's word. Wrong answers are caught whatever it says.
- **The gate.** Lending is behind the site's gate: the wallet rule that the NEURON holders' models use, with `lend` listed in `apps/terminal/deploy/gate-access.json`. Only the story's driver can ask Solana what a wallet holds, so every 30 seconds it signs the list of linked wallets that pass and sends it to `/sync/work/gate`, with the key the node's `gate_key` names. A linked machine is on the list only while its wallet is in a word no more than five minutes old. With no word, an old one or the wallet left out, it is paused: it gets no new work, and what it held goes back in the queue, which also ends a call it had open for work. It carries on by itself when the wallet passes again. Where `lend` is `free`, every linked wallet passes.
- **After a restart.** The node keeps the time of the gate's last word in `lane-gate.json`, so a recent word can't be sent again. It has no word until the driver tells it, and linked machines wait until then.
- **Two files that are read differently.** A corrupt `lane-links.json` stops the node on purpose: without the links a machine would lose its wallet and escape the gate. A corrupt `lane-gate.json` does not: the node says so, keeps linked machines paused until the gate speaks, and refuses every word made before the start.
- **Escaping.** A machine that is out, or whose wallet is blocked, can't be linked to another wallet. A machine the team listed before it linked stays the team's: taking it off the list is not undone by the gate.
- **The team.** The team can take any machine off the list with `neuron-node invite --remove`. A machine it removed, or listed itself, is not let in again by the gate.
- **An older `neuron-node write`.** It knows nothing of links. A paused machine's call is refused with the reason, `paused`, and the older program logs the reason and asks again every 30 seconds, so nothing hangs, and it writes again once its wallet passes.
- **The Operators page** lists each linked machine of the connected wallet with its status: waiting for its card check, waiting for the gate, trial, working, paused by the gate, out, or removed.
- **The trial.** A linked machine is given a quarter of a full share of requests until it has 100 correct answers, then a full share.
- **A wallet that keeps losing machines.** Wrong answers take out that machine only. Once three machines linked to a wallet are out, the wallet is blocked: none of its machines gets work (refused with `blocked`) and it can't link new ones. The team lets it lend again with `neuron-node invite --unblock WALLET`, which gives those machines their chances back.

## What this doesn't give

- **More block makers.** We make every block. Outside cards add room for more answers and change nothing about who runs the chain.
- **A record of who wrote what.** A block doesn't name the operator whose card wrote an answer. Naming one would change what a block holds, so it needs a chain upgrade.
- **Pay.** Nothing is paid for writing answers. Whether that changes, and how, is a separate decision.
- **Privacy.** Every question and answer is public, as it is today.
- **Protection from us.** The node can still leave a request unanswered. It expires and is refunded, as today.

## Steps

Each needs its own go.

1. **Writing for a node, on one laptop.** `neuron-node write`, the node's queue handing work to other machines beside its own cards, and every outside answer read again before the block. Tested on a local chain with two machines' worth of writing, one on the processor and one on the card: one stopped in the middle of a job, one that is late, and one built to change a word, which has to be caught each time and put out at the third. No chain rule changes.

   **Built on 2026-12-18.** How to run it is in [apps/chain/README.md](../apps/chain/README.md#answers-written-on-other-machines).

   - **What was checked,** with the small test model (stories260K) on one laptop: two machines wrote all 40 answers of a chain whose node only read them again, one on the processor and one on the laptop's card, and a replay of that chain ran every answer again and agreed. A machine that stopped three words into a request, and was late with another, lost both to another machine. An answer with one changed word was caught each of the three times, none reached a block, and the key got no more work after the third, also after the node restarted. The node and two separate `neuron-node write` processes were also run by hand, one on the processor and one on the laptop's card, with each key listed after its machine's first start: each wrote 6 of 12 answers, and a replay of that chain agreed.
   - **What it leaves out** of the design above: test questions for a new key, and a conversation's next question going to the machine that kept its working memory. There is no public log or Operators page for it, and no packaged download.
   - **Through the story's driver,** built the same day: the driver starts its node with the keys in `LANE_OPERATORS` and passes a machine's calls on. With the story's model on one laptop, a driver whose node wrote nothing itself and one `neuron-node write` process on the processor: the process wrote all 87 of the story's answers through the driver, the story waited while it was stopped and went on when it came back, and a replay of that chain agreed. It isn't on the live server.
   - **After a wrong answer** nothing more is needed in this step, because every answer from every key is read again anyway. The hundred-in-a-row watch matters from step 4.
   - **Not measured:** a real model, a real card other than the laptop's, two machines on a network, and how long a request should be given (`job_ms` and `word_ms` are guesses).
2. **Our rigs.** The same on the rig's machines against a test chain, with real cards measured and the second look for our own keys. It waits on the card check passing on the rig.
3. **Invited operators on the live testnet.** A short list of keys, test questions first, every answer read again, and the Operators page showing what each key's cards wrote. It waits on the lane being live, a packaged download, and a deploy.
4. **Writing twice.** Pairs and the secret share, which is where outside cards add real room. It waits on a written rule for a wrong answer in a block (decision 2 of [checking-answers.md](checking-answers.md)), because this is the first step where one could get through.
5. **Pay and deposits.** A design of its own.

## Decisions

All five were made on 2026-12-18.

1. **Who joins first:** a short invited list. Opening to anyone comes later.
2. **What a reader sees while an outside card writes:** the words as they come, marked as not on chain.
3. **A wrong answer:** three chances. The key is out at the third.
4. **Pay:** nothing at first, as for operators today. When, and in what, is a separate decision.
5. **The name:** operator. Someone who lends cards is an operator like any other, and is listed on the Operators page. The command is `neuron-node write`. "Validator" is kept for a node that has a say over which blocks the chain accepts, which no outside node has today.
