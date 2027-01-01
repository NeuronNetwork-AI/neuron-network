# Answers written on operators' cards

On Neuron Network, independent operators' graphics cards write the models' answers beside the node's own. Every card has to produce the same bytes for the same question, so an answer from any machine is checked before a block holds it and a wrong one never gets in. An operator with a suitable card runs the operator app, is let in by the team or by linking a wallet, and writes for the chain.

Status: written 2026-12-18. Step 1 was built the same day ([what it has](#steps)). The live chain takes answers from operators' machines: the [operator package](../apps/chain/deploy/operator/README.md) has downloads for Windows, Mac and Linux, and a machine can be [linked to a wallet](#linking-a-machine-to-a-wallet). The decisions at the end were made the same day. It belongs to the model lane ([model-lane.md](model-lane.md)), which says how answers are written and recorded, and it leans on the one-pass check from [checking-answers.md](checking-answers.md). The card check ([packages/model/engine](../packages/model/engine/README.md#checking-a-machines-cards)) runs on every card at the start. Testing every kind of card before each release comes next. The timings are from one laptop.

## In plain words

With this design, graphics cards in other machines write answers beside the node that makes the blocks: the network's own rigs, and cards that operators run at home.

An operator is someone who runs a node of their own. An operator's node follows the chain and runs every block again ([apps/chain/README.md](../apps/chain/README.md#following-a-chain)). With this design it gets a second job, writing answers on its cards. It is the same person, the same key and the same Operators page. An operator can do either job or both.

A card anywhere can write for the chain without being trusted. The model's maths uses whole numbers, so every card that runs a question has to come back with exactly the same answer, byte for byte. An answer from an outside card is checked against that before it goes into a block, and a wrong one is thrown away and written again. There is never a judgement call about whether two answers are close enough.

Three things make this simpler than it sounds:

- **A question is a small, complete job.** What the model writes depends on the conversation as the Ask left it, and on nothing else. A card needs that conversation, a few kilobytes, and the model's file. It needs no copy of the chain.
- **Nothing private leaves the chain.** A question is in a block before any card is given it, so an outside card sees nothing the public can't. The answer is fixed from that moment too: anyone with the model can work it out.
- **The chain's rules don't change.** A block has never said which card wrote an answer, because the bytes are the same whichever one did. Outside cards change the node's software and nothing else. Nodes that follow the chain notice nothing, and it can be switched off at any time.

Making blocks is a separate job: the sequencer makes them and decides what goes in. That is why these machines are called operators. They write answers, and the word validator is kept for a node with a say over which blocks the chain accepts.

## What an operator's machine runs

```
neuron-node write --for https://neuronnetwork.dev --data-dir D --models A,B [--cards all]
```

- **It is tested before it is set up.** `neuron-node models --for https://neuronnetwork.dev --data-dir D` says what the machine has: each card with its memory, the machine's memory, and whether it is sealed. Then it shows each model on the site's list with whether this machine can write answers with it and check the chain with it. `--job write`, `--job check` or `--job both` shows only the models it can run for that job, and the operator chooses from those. A machine that writes answers is given them with `write --models A,B`, or keeps them with `models --choose A,B`. One that checks the chain is given them at each start with `follow --models A,B`, or `models` under `[lane]` in its config, and runs those and the models the chain started with ([which models it runs](../apps/chain/README.md#following-a-chain)). Only a sealed machine is told about private questions ([sealed machines](../packages/model/private-machine/README.md)). A machine at home never takes them. The Operators page shows each machine with its job and its models.
- **It calls the node, never the other way round.** The machine asks the node for work over the chain's public address and holds the request open until there is some, as a following node does for blocks. So it works from behind a home router, with no port opened.
- **It uses the operator's key,** the one a following node makes on its first start (`operator-key.json`). Everything it sends is signed with it: who it is, each request for work, each answer. The node checks the signature before it reads anything else, as it does for a model's upload.
- **It gets the models its operator chose, and no others.** Each file is downloaded once and has to match the hash the chain holds for it, as for a following node. Neither the chain nor the node it writes for can make it download another. Qwen3-4B is 4 GB.
- **It proves its cards before it offers them.** The engine's own check (`neuron-llm lane --check`) runs on every card at the start, and a card that fails is held back. A card that crashes or stops responding during the check counts as failed. If none passes, the machine stops and asks for no work.
- **It takes work when a card is free,** up to 16 questions for a card, the engine's batch. Nobody has to guess how fast a machine is: a slow one asks less often.
- **It keeps each conversation's working memory,** as the node does, so a follow-up question reads the new words. The node offers a conversation's next question first to the operator's key that wrote its last answer. Anyone else, the node's own cards included, is held off for `follow_ms` (2 seconds unless set) from the first time the question is held, and after that anyone takes it. The wait doesn't apply to a first question, to a writer whose key is out, or to a writer whose latest call doesn't name the question's model. The node remembers the last writer of up to 4,096 conversations, the oldest dropped first, and nothing survives a restart.
- **It gets readers' chats first, and the story never.** The node's own cards keep the conversations of the owners in `keep_owners`, the live story's. Every other conversation, such as a reader's chat, waits up to `follow_ms` for a machine that hosts its model before the node's cards write it, and goes to the node's cards at once when a machine that took it runs late. Reading other machines' answers again goes to the machines first too, for `check_wait_ms`.

What the machine needs: Windows or Linux with Vulkan, or a Mac, and a card with 64-bit integers in its shaders. For Qwen3-4B, a card with 8 GB is the estimate: 4.0 GB of weights, 151 MB for each full conversation and working room ([the engine](../packages/model/engine/README.md#checking-a-machines-cards)). NVIDIA cards have those integers under Vulkan. Apple's M-series chips and NVIDIA cards are the ones the engine has run on. The [operator package](../apps/chain/deploy/operator/README.md) has the downloads, a Docker image for Linux, and what has been tested on each system.

## How a request goes

```mermaid
sequenceDiagram
  participant A as Asker
  participant N as The node
  participant O as An operator's card
  participant C as One of the node's cards
  A->>N: Ask, in block N
  O->>N: any work? (the operator's machine calls the node)
  N-->>O: the conversation as it waits
  O-->>N: words as they are written
  N-->>A: the words, marked as not on chain
  O->>N: the answer, signed
  N->>C: is this what the model writes?
  C-->>N: yes, or the first word that differs
  N-->>A: the answer, in block N+k
```

1. **Ask.** The transaction lands in a block and the conversation waits.
2. **Hand out.** The node's queue gives the request to an operator's machine that asked for work and holds the model. The job is the conversation's account as it waits and nothing else. It has a time limit worked out from its size.
3. **Write.** The card writes the answer and the machine sends it back: the words, how it ended, where the sampling stood and the work fingerprint. This is the same record a block holds. The asker sees the words as they come, marked as not on chain (decision 2).
4. **Check.** The answer is checked before it is used, as the next section says.
5. **Record.** A checked answer goes to the next block in the order the Asks landed, exactly as one from the node's own card does.

A machine that goes quiet loses the job when its time is up, and the job goes to another card. At worst a request waits out its time (3,000 blocks unless the chain's rules say otherwise), expires and is refunded, as it does when no card can run it.

## Checking an outside answer

An answer in a block can't be taken back, and every node that runs the block again has to get the same bytes. So a wrong answer must be caught before the block. There are three ways to do that, and they cost very different amounts.

| | How | What it costs | What it catches |
|---|---|---|---|
| **Read it again** | One of the node's own cards reads the finished answer in one pass | 2.2 s for a short answer on the laptop's card. On a busy card, about 85% of what writing it took | Everything |
| **Write it twice** | Two different operators get the same job. Neither sees the other's answer, and the two must be equal | Half of the outside cards' work | A card's chance faults. Not two operators working together, and not the same bug on both |
| **Read some again** | The node's cards read a share of answers picked in secret | That share of the first row | A cheat, sooner or later. One wrong answer may get through |

**Why outside cards write twice, and don't check each other.** A card asked "is this answer right?" can say yes without doing the work. A card asked to write can't make up the fingerprint, which covers the numbers under every word, without running the model. So in this design the node's own cards read answers again, and outside cards write. On a chain with [levels](checking-answers.md#4-levels-the-app-chooses), a level 1 answer is read again by another operator's machine when there is one.

**An answer can't be copied the way a report can.** An operator's report repeats values that are public as soon as the block is, so it shows who signed it and not that the work was done. An answer is asked for before any block holds it. To have it, a machine runs the model or gets it from someone who did.

**Two writes catch a card's chance faults.** The most likely fault is a consumer card that adds wrong now and then, from heat or failing memory. Two cards making the same chance mistake on the same word doesn't happen. Two writes miss two other things:

- **The same bug on both cards.** A driver that works a product out wrong does it the same way on every card of that make. So a pair is drawn from two different makes of card where it can be, and the card check at the start and the test questions are there to find such a bug before any real work.
- **One person running both cards** and sending the same wrong answer from each.

The secret share covers both, and the second is also why the first operators are invited (decision 1).

**When two answers differ,** one of the node's cards reads them. That shows which operator's card is wrong, or that both are, and the right answer is the one recorded.

**Three wrong answers put an operator out** (decision 3). With whole numbers there is no near miss: a wrong answer means broken hardware, a broken build or a lie. It is never recorded, whichever chance it is.

- **After a wrong answer** the key keeps getting work, and every answer it sends is read again on the node's cards until a hundred in a row are right. Its answers waiting for a block are read again before they are used.
- **At the third** the key stops getting work. The operator can run the card check and ask to come back.

### What outside cards add

Counted in cards' worth of answers, for ten outside cards as fast as the laptop's. On that card, 16 answers of 200 words took 40.5 seconds to write and 34.5 to read again.

| How outside answers are checked | Answers added | Node's cards spent checking | Gain |
|---|---|---|---|
| Every one read again on the node's cards | 10 | 8.5 | 1.5 |
| Written twice, and 1 in 10 read again | 5 | 0.4 | 4.6 |

So reading everything again proves the plumbing and adds almost nothing, and writing twice is where the gain is. While the node's own cards are idle, reading costs nothing but power. Outside cards matter when the node's are busy, and that is when reading costs the most. These numbers come from the laptop's card.

### Cards the network doesn't use

A machine checks its cards at every start. It then tells the node each card's name and driver, its system, and what the check found with each model (`/sync/work/cards`), and says it again every hour. On a Mac the driver is part of macOS, so its version is what is said.

- **A kind of card is refused when machines of two owners or more fail the same way:** the same card, driver and system, wrong with the same model at the same place in the check. Machines linked to one wallet count as one owner.
- **It isn't refused** when as many owners' machines pass, or when a machine with that card has had 100 answers found right and none wrong. So a few made-up reports can't take away a card that is known to work.
- **A card that stopped or was too slow** says nothing about others of its kind. That is that machine's heat, power or load, and its own check already keeps the card out.
- **A machine with a refused card** is told before it asks for work and stops using that card, or stops if it has no other. A newer driver is another kind, so it can be used as soon as it passes on that machine.
- **What a machine says of its cards is only its word.** Reading its answers again is still what decides whether they count.

The node keeps the last report of each machine for 30 days, in `lane-card-reports.json`.

### Which cards wrote an answer

The node keeps which cards a machine has beside each answer it sends, so a fault that follows one kind of card or driver can be found later. Each line of `lane-answer-cards.jsonl` holds the time, the request, the machine, its software, its system, and the name and driver of every card that passed its check. `answer` is `taken` when the answer came in. A line with `wrong` is added when it is found wrong, which can be at once.

To count wrong answers for each kind of card:

```bash
jq -r 'select(.answer == "wrong") | .kinds[] | .system + ", " + (.cards | map(.name + " " + .driver) | join(" + "))' \
  lane-answer-cards.jsonl | sort | uniq -c | sort -rn
```

- **It never changes what happens to an answer.** It is the machine's own word about its cards.
- **A machine with several kinds of card** doesn't say which of them wrote an answer, so each is listed.
- **It takes 32 MB at most.** At 16 MB the file becomes `lane-answer-cards.older.jsonl`, in place of the one before it.
- **Public answers only.** Private questions never pass through here.

## The network's own rigs

The engine spreads work over the cards in one machine. The rigs are several machines, so they need this too:

- Each rig runs `neuron-node write` against the node, with a key the node's settings name as a rig's.
- Rig keys read answers again as well as writing them.
- Their own answers get the second look from [checking-answers.md](checking-answers.md#3-a-second-look-before-the-block). Its defaults are every answer while cards are idle and one in ten when all are busy.
- The software treats a rig like any operator's machine from the first day: signed, timed, and watched when wrong. Opening it to others then needs no new design.

**The node no longer has to sit beside the cards.** A rig calls out to the node, so the node can stay on a hosted server while the rigs are wherever the cards are. That bears on hosting ([model-lane.md](model-lane.md), decision 4). One cost: a node runs the answers since its last snapshot again when it restarts, and without a card it does that on its processor or takes its own record as written.

## What can go wrong

| | What happens | What deals with it |
|---|---|---|
| A faulty card | An answer comes out different now and then | The check before the block. The key is watched after the first and out at the third |
| A lazy operator | The machine runs a smaller model, or sends made-up words | The first answers checked, three of them at most |
| One person, two keys | A pair agrees with itself | The secret share. An invited list at first |
| A machine that takes work and sits on it | Answers come late | The time limit. The job goes to another card, and that operator is offered less |
| Many made-up operators | The node spends its time on greetings | Signatures before anything is read, a list of keys, limits for each key |
| Wrong words on the reader's screen | A reader sees words that are then replaced | They are marked as not on chain. They can be held until checked for a key that is being watched |
| A build that doesn't match | Answers differ on every question | The card check at the start, test questions, then the first checks |
| The node hands out a made-up job | An operator's work is wasted | Once writing is paid for, a job is to carry what `check-answer` checks, so an operator can see the chain asked |

## Settings

On the node. Off unless the section is there. Step 1 has these ([apps/chain/README.md](../apps/chain/README.md#answers-written-on-other-machines)):

```toml
[lane.outside]
keys = ["…", "…"]    # the first list of invited operators' keys. The node then keeps its own, in its data dir
invite_key = "…"     # the key whose signature adds keys to that list or takes them off it, with no restart
gate_key = "…"       # the key whose signature says which wallets pass the site's gate for lending: it never takes work
site = "https://…"   # the site whose words link a machine to a wallet. Without it the node takes no link
open = false         # true: any key may take work, and the list is ignored
chances = 3          # wrong answers before a key stops getting work
write_here = true    # false: the node's own cards read operators' answers again and write none
job_ms = 30000       # a machine's time for a request: this much,
word_ms = 500        # and this much more for each word it may read or write
follow_ms = 2000     # how long a conversation's next question waits for whoever wrote its last answer
late_cut_pct = 25    # the share a machine loses for each request it ran out of time with, until made up for
late_floor_pct = 10  # the least share it is ever given
late_recover = 2     # answers in time that make up for one such request
```

Proposed for the later steps:

```toml
ours = ["…"]         # the rigs' keys: they also read answers again
check = "all"        # all: every outside answer is read again. twice: two operators, and a share read again
share = "1/10"       # the share read again when check = "twice"
hold_words = false   # true: an outside card's words reach the reader once checked
```

The routes sit under `/sync/work` on the address the chain is read from, beside the rest of what another machine asks a chain's node for. The story's driver passes them on to its node and lists the keys in `LANE_OPERATORS` ([apps/api/deploy/README.md](../apps/api/deploy/README.md#answers-written-on-other-machines)). What each key did (answers written, late, wrong) is kept in a file beside the chain's data. It is to go into the operators' public log, which comes next, with the Operators page showing it beside what the operator's node has checked. Before a new key gets real work it is to write a few test questions that the node's cards have already answered.

## Linking a machine to a wallet

Someone who lends a card can link the machine to their wallet and be let in without the team. It runs on the test network.

- **The link.** On the Operators page the owner connects a wallet, enters the machine's address and signs [words](#the-words-a-wallet-signs) that say this wallet owns that machine. The machine runs `neuron-node link` with the signed words and signs the call with its own key. The node refuses the link unless both signatures are good, the words were made on the node's own site for this chain and this machine, their five minutes haven't run out, and the link is later than the machine's last one. So a captured link can't point a machine back at an old wallet, also after the node restarts. `neuron-node link` sends nothing when the words name another site than its `--to`. The links are kept in `lane-links.json` in the node's data dir.
- **A machine that checks the chain links too,** with the same command from its data dir, so it can be paid once checking is. It checks whether it is linked or not. The Operators page marks one that isn't as not linked, and counts a link from the day after it was made, so the list doesn't show when its operator was at the machine. Among the wallet's machines it shows as checking the chain, and it is never listed as a machine joining to write unless it asked to join. A machine that does both jobs checks the chain with the key it writes with (`follow --key`), so it is one machine, with one link.
- **An older `neuron-node link`.** Linking needs version 0.2.0. The node tells an older one so. Links made before stay.
- **Letting in.** A linked machine asks to join once its cards pass their check, as before. When its wallet passes the gate, the node lists it by itself, once. The card check runs on the lender's own machine, so it is the lender's word. Wrong answers are caught whatever it says.
- **The gate.** Lending is behind the site's gate: the wallet rule that the NEURON holders' models use, with `lend` listed in `apps/api/deploy/gate-access.json`. The story's driver reads what a wallet holds on Solana, so every 30 seconds it signs the list of linked wallets that pass and sends it to `/sync/work/gate`, with the key the node's `gate_key` names. A linked machine stays on the list while its wallet is in a word no more than five minutes old. With no word, an old one or the wallet left out, it is paused: it gets no new work, and what it held goes back in the queue, which also ends a call it had open for work. It carries on by itself when the wallet passes again. Where `lend` is `free`, every linked wallet passes.
- **What visitors do never pauses a lender.** Lenders' balances have lookups of their own, 240 a minute, apart from the 120 a minute that readers signing in share. With two Solana providers set, linked wallets are followed live and need almost none. Past that number the wallets take turns: every other lookup goes to the one read longest ago, and the rest to wallets never read, in the order they came. So linking machines to new wallets again and again can't keep a lender from being read. Looking at a wallet's machines reads no balance: it shows what the gate last found.
- **A failed check changes nothing.** Only a balance that was read changes a wallet's verdict. While Solana can't be reached, what was last read stands, with no time limit: a lender who sells meanwhile keeps lending until the next read, and their answers are checked all the same. After 10 minutes without a read the server's log says how many wallets that is, and so does `lending` in `/feed/health`.
- **The last verdicts are kept** in `lender-verdicts.json`, so the gate's first word after a restart is the same as its last. A wallet that was never read doesn't pass yet, and its machine shows as "not checked yet".
- **After a restart.** The node keeps the time of the gate's last word in `lane-gate.json`, so a recent word can't be sent again. It has no word until the driver tells it, and linked machines wait until then.
- **Two files that are read differently.** A corrupt `lane-links.json` stops the node on purpose: without the links a machine would lose its wallet and escape the gate. A corrupt `lane-gate.json` does not: the node says so, keeps linked machines paused until the gate speaks, and refuses every word made before the start.
- **Escaping.** A machine that is out, or whose wallet is blocked, can't be linked to another wallet. A machine the team listed before it linked stays the team's: taking it off the list is not undone by the gate.
- **The team.** The team can take any machine off the list with `neuron-node invite --remove`. A machine it removed, or listed itself, is not let in again by the gate.
- **An older `neuron-node write`.** It knows nothing of links. A paused machine's call is refused with the reason, `paused`, and the older program logs the reason and asks again every 30 seconds, so nothing hangs, and it writes again once its wallet passes.
- **Who hears that a machine is paused or blocked.** Only the machine itself. A machine's address is public, so the node checks the call's signature before it says how the machine stands. A call signed by anyone else gets the same answer whether the key is working, paused, blocked or unknown. The most a call may be is the same for every key too.
- **The Operators page** lists each linked machine of the wallet that [signed in](#signing-in-to-see-your-machines) with its status: waiting for its card check, waiting for the gate, not checked yet, trial, working, paused by the gate, out, removed, or checking the chain.
- **The trial.** A linked machine is given a quarter of a full share of requests until it has 100 correct answers, then a full share.
- **A wallet that keeps losing machines.** Wrong answers take out that one machine. Once three machines linked to a wallet are out, the wallet is blocked: none of its machines gets work (refused with `blocked`) and it can't link new ones. The team lets it lend again with `neuron-node invite --unblock WALLET`, which gives those machines their chances back.

### Signing in to see your machines

Which machines a wallet runs is told to that wallet alone. A wallet's address is public, so knowing it is not enough: the wallet signs [words](#the-words-a-wallet-signs) with the action `See my machines. This shows that the wallet is yours. Signing costs nothing and moves no funds.`

- **One signature lasts a day,** for every tab of that browser. The page asks for it when the reader connects a wallet there. A wallet that comes back by itself is not asked: the page shows a button instead.
- **It is a sign-in of its own.** The holders' sign-in turns away a wallet that holds too little, and the owner of a paused machine is exactly who needs to see why. Neither sign-in works in place of the other.
- **Without a sign-in every answer is the same,** a 401 with the same words, for a wallet with machines, a wallet without and no wallet at all.
- **The page keeps a pass, not a cookie.** The site sets no cookies, and another site can't make a browser send the pass. It is in the browser's `localStorage`. The server keeps only its hash, in `machine-passes.json`, so a restart signs nobody out and the file opens nothing.
- **Disconnecting the wallet** on any page of the site ends all of that wallet's sign-ins, in other browsers too.
- **No wallet's address is in a web address,** so it is in no access log. Linking a machine sends it in the body too.

## The words a wallet signs

Linking a machine, signing in to see your machines and signing in as a holder use one form, the text of [Sign In With Solana](https://github.com/phantom/sign-in-with-solana), always with these twelve lines:

```
neuronnetwork.dev wants you to sign in with your Solana account:
WALLET

Link machine MACHINE to my wallet. This says the wallet owns that machine. Signing costs nothing and moves no funds.

URI: https://neuronnetwork.dev
Version: 1
Nonce: 3f9a1c7e5b2d4860
Issued At: 2026-12-29T14:05:09.120Z
Expiration Time: 2026-12-29T14:10:09.120Z
Resources:
- urn:neuron:chain:GENESIS
```

- **The fourth line is the action.** The server and the node compare it whole, so a signature for one action, or one machine, is no signature for another. Anything a wallet signs later gets a line of its own.
- **The chain is under Resources.** Sign In With Solana's own `Chain ID` names one of Solana's networks, and a wallet may refuse a value it doesn't know.
- **They count for five minutes,** and may be at most a minute ahead of the clock that checks them.
- **They work once.** The site's server remembers the words it took until they run out, and refuses words made before it started, so a restart doesn't let old ones in. For a link, the rule that it must be later than the machine's last one does the same. The server keeps no list of words it handed out, because anyone could fill it.
- **A wallet that has `solana:signIn` is given the site as a field,** so it can compare the site with the page that asks. If it writes the text its own way, the page asks it to sign this text instead. If it refuses, the page stops. Other wallets, and Phantom's older way, sign this text as a message.
- **Both sides read the same [examples](../apps/chain/node/tests/fixtures/wallet-words.json)** in their tests: the server ([wallet-words.ts](../apps/api/signatures/wallet-words.ts)) and the node ([wallet_words.rs](../apps/chain/node/src/wallet_words.rs)).

Reader picks, a reader's character and questions to the cast still have older words of their own, which don't name the site.

## Where this fits

- **Blocks.** The sequencer makes the blocks, and anyone can check every one. Outside cards add room for answers. More block producers come with mainnet.
- **A record of who wrote what.** A block doesn't name the operator whose card wrote an answer. Naming one would change what a block holds, so it needs a chain upgrade.
- **Pay.** Writing answers is unpaid on the test network. Pay and deposits are step 5.
- **Privacy.** Questions and answers on the model lane are public, which is what lets every machine check them. Private mode is rolling out as a path of its own.
- **A request left unanswered** expires and is refunded in full.

## Steps

1. **Writing for a node, on one laptop.** `neuron-node write`, the node's queue handing work to other machines beside its own cards, and every outside answer read again before the block. Tested on a local chain with two machines' worth of writing, one on the processor and one on the card: one stopped in the middle of a job, one that is late, and one built to change a word, which has to be caught each time and put out at the third. No chain rule changes.

   **Built on 2026-12-18.** How to run it is in [apps/chain/README.md](../apps/chain/README.md#answers-written-on-other-machines).

   - **What was checked,** with the small test model (stories260K) on one laptop: two machines wrote all 40 answers of a chain whose node read them again and wrote none, one on the processor and one on the laptop's card, and a replay of that chain ran every answer again and agreed. A machine that stopped three words into a request, and was late with another, lost both to another machine. An answer with one changed word was caught each of the three times, none reached a block, and the key got no more work after the third, also after the node restarted. The node and two separate `neuron-node write` processes were also run by hand, one on the processor and one on the laptop's card, with each key listed after its machine's first start: each wrote 6 of 12 answers, and a replay of that chain agreed.
   - **Since then** a follow-up goes first to the machine that wrote the last answer (`follow_ms`), the Operators page lists each linked machine's status, and the [operator package](../apps/chain/deploy/operator/README.md) has downloads. Test questions for a new key, and a public log of what each key wrote, come next.
   - **Through the story's driver,** built the same day: the driver starts its node with the keys in `LANE_OPERATORS` and passes a machine's calls on. With the story's model on one laptop, a driver whose node wrote nothing itself and one `neuron-node write` process on the processor: the process wrote all 87 of the story's answers through the driver, the story waited while it was stopped and went on when it came back, and a replay of that chain agreed. The live server runs it ([deploy guide](../apps/api/deploy/README.md#answers-written-on-other-machines)).
   - **After a wrong answer** nothing more is needed in this step, because every answer from every key is read again anyway. The hundred-in-a-row watch matters from step 4.
   - **For the later steps:** a real model, cards other than the laptop's, two machines on a network, and how long a request should be given (`job_ms` and `word_ms` are starting values).
2. **The rigs.** The same on the rig's machines against a test chain, with real cards measured and the second look for the rigs' keys. It waits on the card check passing on the rig.
3. **Invited operators on the live testnet.** A short list of keys, test questions first, every answer read again, and the Operators page showing what each key's cards wrote. The lane is live, the package is out, and the live server takes machines the team lets in or that a wallet links. Test questions and what each key's cards wrote come next.
4. **Writing twice.** Pairs and the secret share, which is where outside cards add real room. It waits on a written rule for a wrong answer in a block ([choice 2 of checking-answers.md](checking-answers.md#choices)), because this is the first step where one could get through.
5. **Pay and deposits.** A design of its own.

## Decisions

All five were made on 2026-12-18.

1. **Who joins first:** a short invited list. Opening to anyone comes later.
2. **What a reader sees while an outside card writes:** the words as they come, marked as not on chain.
3. **A wrong answer:** three chances. The key is out at the third.
4. **Pay:** nothing on the test network. Pay and deposits come with step 5.
5. **The name:** operator. Someone who lends cards is an operator like any other, and is listed on the Operators page. The command is `neuron-node write`. "Validator" is kept for a node that has a say over which blocks the chain accepts, which no outside node has.
