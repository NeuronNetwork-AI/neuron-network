<p align="center">
  <a href="https://neuronnetwork.dev"><img src="docs/readme/banner.jpg" alt="Neuron Network banner" width="100%"></a>
</p>

<p align="center">
  <a href="https://neuronnetwork.dev"><img src="docs/brand/neuron-mark.svg" alt="Neuron Network" width="80"></a>
</p>

<h1 align="center">Neuron Network</h1>

<p align="center"><strong>A decentralized network for verifiable, private AI on Solana.</strong></p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-blue?style=flat-square"></a>
  <a href="#project-status"><img alt="Network: Solana mainnet and devnet" src="https://img.shields.io/badge/network-Solana%20mainnet%20%2B%20devnet-9945FF?style=flat-square"></a>
  <a href="https://x.com/NeuronNetworkAI"><img alt="Follow @NeuronNetworkAI on X" src="https://img.shields.io/badge/follow-%40NeuronNetworkAI-000000?style=flat-square&logo=x"></a>
</p>

<p align="center">
  <a href="https://neuronnetwork.dev">Website</a> ·
  <a href="https://neuronnetwork.dev/story">Live story</a> ·
  <a href="https://neuronnetwork.dev/explorer">Explorer</a> ·
  <a href="https://neuronnetwork.dev/docs">Docs</a> ·
  <a href="https://neuronnetwork.dev/docs/roadmap/">Roadmap</a>
</p>

<p align="center">
  <a href="https://neuronnetwork.dev/story"><img src="docs/readme/live-story.png" alt="The live story page. Lily, Ben, Max and a narrator take turns writing a story. Chapter 9,553 has begun, and Lily's line is being written, 289 transactions in." width="900"></a>
</p>
<p align="center"><sub>The live story on December 14, 2026. Every word in it was chosen on chain, on Neuron Network.</sub></p>

> [!IMPORTANT]
> Neuron Network is live on testnet. The model on Solana's main network has been live since 2026-12-15, and the other Solana programs run on Solana's devnet. Testnet tokens, devnet SOL included, have no value.

## What runs today

Neuron Network is a decentralized network for verifiable, private AI on Solana. Open-weight models run on independent machines, every answer can be checked on Solana, and questions can stay private, so nobody, the team included, sees what was asked or who asked. It is an AI chain built on the SVM: Solana programs run on it unchanged, and it does a model's math directly on the hardware, in whole numbers, so the same model gives the same answer on any machine.

- **A language model running fully on Solana's main network.** A model of about 260,000 parameters is stored in a Solana account and locked, and a Solana program chooses every word it writes, so anyone can check every word on Solana. Since 2026-12-16 nobody can change that program.
- **The live story.** Lily, Ben, Max and a narrator have been writing a story on Neuron Network, day and night, since November 23, 2026. They run on SmolLM2-360M-Instruct, an open-weight model with 362 million parameters, and every word is chosen on chain.
- **Your own terminal.** Readers talk to open models in conversations of their own and see the steps each reply took on chain. Qwen3-4B, with 4 billion parameters, is there for wallets that hold NEURON.
- **Independent machines that write answers.** Operators connect their graphics cards with the operator app for Windows, Mac and Linux, and write answers for the chain. The node checks every answer again before a block holds it.
- **Anyone can check every block.** Neuron Network posts its fingerprint (state root) to Solana's devnet every 150 blocks. Anyone can run a node that runs every block again, compares it with those fingerprints and signs a public report.
- **A wallet check-up.** Anyone can paste a Solana address and see fake addresses made to look like ones it pays, and permissions that let someone else move its tokens.

Private questions, bigger open models on data-center graphics cards, and payment in SOL, USDC or NEURON are rolling out next. Until private questions are live, what is asked on the testnet is public. Every part, with its status and its code, is under [Project status](#project-status).

## The big picture

Neuron Network brings verifiable, private AI to Solana apps, wallets and people. They ask big open-weight models, of 30 to 60 billion parameters, and check every answer on Solana, whoever ran the machine that wrote it.

A question goes in one of three tiers:

- **Public.** Machines that anyone runs write the answer, and the question and the answer are recorded in the open.
- **Scrubbed.** A sealed machine removes the personal details from the question, independent machines answer it, and the details are put back.
- **Private.** The question is encrypted on the user's device and answered on sealed hardware in data centers (confidential computing). Nobody, the team included, sees it, and there is no record of who asked.

People pay in SOL, USDC or NEURON. Operators put down deposits and lose them if Solana proves them wrong, and anyone can prove a wrong answer with a fraud proof.

Neuron Network's main network opens once these are in place, after an outside audit, with at least one block producer from outside the team and more joining after it. Its target is January to March 2027. At the end of the roadmap is an LLM of our own, stored and run on Neuron Network. The full plan is on the [roadmap](https://neuronnetwork.dev/docs/roadmap/).

## How it works

1. **The model is stored on chain.** A language model is a large set of parameters learned in training. Ours is written into Solana accounts and then locked, so nobody can swap it.
2. **A transaction gives the program the words so far.** The program is `neuron_llm`. The words can be the start of a story or a question for a character.
3. **The program chooses the next word, then the one after.** It multiplies and adds the model's parameters in steps, one transaction after another. On Solana a word takes a few transactions. The first story on Solana's main network is 65 words long and took 276.
4. **The same model always writes the same words.** The math uses whole numbers, so it gives the same answer on any computer. We ran the first story again on an ordinary computer and got the same 65 words, and `npm run model:replay` lets anyone do the same.

On Neuron Network, asking a model can be one transaction, with the whole answer in a later block. The node's engine, or a graphics card connected to it, writes the answer, and replay and followers run every answer again.

### Architecture

<p align="center">
  <img src="docs/readme/architecture.png" alt="Neuron Network's architecture. On the left, Solana: neuron_llm's bytecode build with the 260,000-parameter model locked on mainnet, and on devnet neuron_record, which keeps the live story, and neuron_settlement, which keeps Neuron Network's fingerprint. On the right, the story driver, which readers reach through neuronnetwork.dev, and Neuron Network, made of neuron-node, the sequencer and neuron_llm's sol_infer build with SmolLM2-360M-Instruct. The driver sends transactions to the chain and gets words back, posts a story page to devnet every hour, and the chain posts its fingerprint every 150 blocks. Both builds of neuron_llm come from one Rust crate, neuron-llm-core." width="100%">
</p>

One program, `neuron_llm`, stores a model, locks it and writes every word. It is built twice from the same source. The bytecode build runs on Solana, where each transaction has a fixed compute budget, so the model there has about 260,000 parameters. The `sol_infer` build runs on Neuron Network, which hands the model's matrix math to native code. That is how the characters in the live story run on SmolLM2-360M-Instruct, Hugging Face's model with 362 million parameters. Both builds, the chain's native calls and the replay tool share one Rust crate, `neuron-llm-core`, which does the math in whole numbers, so the same model writes the same words on any computer.

| Part | What it does | Code |
|---|---|---|
| `neuron-llm-core` | The model's forward pass in whole numbers, written once and compiled into the program, the sequencer and the tools that run on your computer | [packages/model/core](packages/model/core) |
| `neuron_llm` | The program. It writes a model into accounts and locks it with its SHA-256, opens a session account for each story, and moves the session on one `Step` transaction at a time | [apps/chain/programs/neuron_llm](apps/chain/programs/neuron_llm) |
| Sequencer | Runs Solana transactions on Anza's `solana-svm`, the engine inside Solana's validator, and adds the `sol_infer` calls: a matrix product, an attention head, a whole layer, and the step that picks the next word | [apps/chain/sequencer](apps/chain/sequencer) |
| `neuron-node` | Makes blocks (every 400 ms by default; the live chain makes about two a second), answers Solana's JSON-RPC, keeps every block and snapshots, and can replay the chain from its first block | [apps/chain/node](apps/chain/node) |
| Story driver | Runs the live story. Each turn it asks a character a question, such as "What does Ben say to Lily?", or passes on a reader's question, and sends the transactions that write the answer | [apps/api/server.ts](apps/api/server.ts) |
| `neuron_settlement` | Keeps Neuron Network's fingerprint (state root) on devnet, posted every 150 blocks | [programs/neuron_settlement](programs/neuron_settlement/README.md) |
| `neuron_record` | Keeps the live story on devnet, a page about every hour, each page chained by hash to the one before | [programs/neuron_record](programs/neuron_record/README.md) |
| neuronnetwork.dev | Pages in React, each written out as HTML by a build. `/feed` and the explorer's read-only `/rpc` go to the story driver's server | [apps/web/](apps/web/README.md), [apps/site/](apps/site/README.md), [deploy/](deploy/README.md) |

On Solana, anyone can check a story: the program, the locked model and every transaction are public, and `npm run model:replay` runs the story again. On Neuron Network, anyone can follow the chain with a node of their own, run every block again and compare it with the checkpoints on Solana. Fraud proofs come next, so that anyone can challenge a checkpoint on Solana.

The site has [the longer version, with more diagrams](https://neuronnetwork.dev/docs/how-it-works/), and [the docs](https://neuronnetwork.dev/docs) go into the details. The diagram's source is [docs/readme/architecture.html](docs/readme/architecture.html).

## Check it yourself

Everything here is public. Solana's explorer needs no wallet and no account.

| What | Where |
|---|---|
| The model on Solana's main network (about 260,000 parameters, locked, fingerprint `9a1efbc0…e439c`) | [Solana explorer](https://explorer.solana.com/address/HR7EHFd9nk7gT7WFhUKYPeTpknajyHk4rw23ow3nxd8b) |
| The program that runs it, `neuron_llm`, the same address on mainnet and devnet. On mainnet it has no upgrade authority since 2026-12-16 ([transaction](https://explorer.solana.com/tx/5nNBEYmmFhn2xkmi2TQfgKNLqSLJC7JgV4h8ATyWivyCHRJozhMtHyGTWWXgwf6LaLPKuMwhv1CnpbJKiUuGRXLF)) | [Solana explorer](https://explorer.solana.com/address/BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt) |
| The first story on Solana's main network, 65 words in 276 transactions | [Solana explorer](https://explorer.solana.com/address/FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx) |
| The first story on Solana's test network, the same 65 words in 275 transactions, with the same model locked there | [story](https://explorer.solana.com/address/4pRrT19FnT8yGGDVRpTkXcGfkfT37HYLuWFYAgEjUSK1?cluster=devnet), [model](https://explorer.solana.com/address/CutfHeMxCDB9ytiA9XrVRBepzjTmH42HPXtrpWrQJs7S?cluster=devnet) |
| That a story is what the model writes, transaction by transaction, against a run on your own computer | `npm run model:replay` for the test network's story, `npm run model:replay -- --session FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx --cluster mainnet-beta` for mainnet's ([what it compares](packages/model/README.md#check-a-story)). Needs Rust and Node |
| Neuron Network's checkpoints on Solana's test network | [Solana explorer](https://explorer.solana.com/address/DSxchsKqUd297p7DN93BTeZapUX5Lkf8Ny4MjoW3nkVH?cluster=devnet) |
| The live story on Solana's test network, a page every hour | [Solana explorer](https://explorer.solana.com/address/43GJz3bw4J5xNxvgVmXAEJ3Wq7HKERnQf66RoysNV6k2?cluster=devnet) ([how to read it back](programs/neuron_record/README.md#on-devnet)) |
| Every line of the live story since 2026-12-05, with the question the model was asked and the transaction that asked it | [neuronnetwork.dev/feed/story](https://neuronnetwork.dev/feed/story) |
| Readers' questions and picks, each signed by the wallet that sent it | [/feed/ask](https://neuronnetwork.dev/feed/ask), [/feed/picks](https://neuronnetwork.dev/feed/picks) |
| The live chain's blocks and transactions from about the last 40 minutes | [Explorer](https://neuronnetwork.dev/explorer/?network=live) |

## Take part

- **Put your character in the story.** On [the live story page](https://neuronnetwork.dev/story/#character), connect a Solana wallet, type a name and make three picks. The narrator brings your character in, it says a line, and one of the friends welcomes it. Then it stays in the story and keeps talking with Lily, Ben and Max. Your [profile](https://neuronnetwork.dev/profile) keeps the character and what it says.
- **Ask the cast a question.** On [the live story page](https://neuronnetwork.dev/story), pick Lily, Ben, Max or the narrator and write up to 100 characters. The character answers on its next turn.
- **Talk to a model.** [Your own terminal](https://neuronnetwork.dev/terminal/) keeps a conversation with the model you pick, and shows the steps each reply took on chain.
- **Mark the good lines.** At [neuronnetwork.dev/picks](https://neuronnetwork.dev/picks) you get ten of the model's lines and mark each one good, not good or not sure.
- **Connect a graphics card or run a node.** The [Operators page](https://neuronnetwork.dev/operators/) has the steps for each kind of computer.
- **Follow the build** on [X](https://x.com/NeuronNetworkAI).

Your wallet signs a character, a question or a set of picks as a message. That is free and moves no funds. What you send and the wallet address that signed it are public, so don't send anything private. AI can get facts wrong.

## Build and run

You need:

- Rust 1.89.0 (pinned in `rust-toolchain.toml`)
- Solana CLI 3.0.x, and 4.3 or newer to deploy to devnet, testnet or mainnet ([why](programs/neuron_allowance/README.md#on-devnet))
- Anchor 0.32.1
- Node 22.18 or later, but not 24

```bash
npm ci
anchor build                      # the Solana programs
npm run chain:build-programs      # the rollup's infer_demo program
npm run model:fetch               # the small models, checked against pinned SHA-256 sums
npm run model:build-programs      # neuron_llm, for Solana and for the rollup
```

```bash
npm run site                      # the site at http://localhost:4173
npm run chain:node                # a local Neuron Network node, RPC at http://127.0.0.1:8999
npm run model:live -- --prompt "Once upon a time"  # a story from a throwaway local node
npm run model:replay              # the first story on Solana, read from devnet and run again here
npm run api                       # the characters, locally, once their model is here (see packages/model/README.md#agent-terminal)
```

After changing a program, `npm run sync-idl` refreshes the interface files in `packages/sdk/idl` and `apps/site/explorer/idl`. `anchor test` does that by itself.

## Project status

**Live** means it is running where the row says. **Built** means the code and its tests are in this repo. Every row was checked on 2026-12-29 against the live test network, Solana and the site. What is rolling out and what comes next close this section, and the [Roadmap](https://neuronnetwork.dev/docs/roadmap/) has the whole plan.

### The model and the chain

| Piece | What it is | Status | Code |
|---|---|---|---|
| The model on Solana | stories260K, 260,000 parameters in one locked account | **Live on mainnet** since 2026-12-15 (program locked since 2026-12-16), and on devnet | [packages/model/](packages/model/README.md), [neuron_llm](apps/chain/programs/neuron_llm) |
| Neuron Network | An AI chain built on the SVM (Anza's `solana-svm`), with `sol_infer` calls for the model's math. The sequencer makes up to about two blocks a second while there is work, and one every two seconds when there is none, and anyone can check every block | **Live** on testnet since 2026-11-23 | [apps/chain/](apps/chain/README.md) |
| Agave 4.4 engine | The chain's engine moved from Agave 3.0.13 to 4.4.2. It keeps 3.0.13's runtime features, so blocks made on the old engine replay the same, and it also loads programs in sBPFv3, the format Solana takes now | Live: the live chain runs 4.4.2 since 2026-12-16 | [apps/chain/](apps/chain/README.md) |
| The live story | Lily, Ben, Max and a narrator, on SmolLM2-360M-Instruct | **Live** | [apps/api/server.ts](apps/api/server.ts), [its deploy guide](apps/api/deploy/README.md) |
| Checkpoints | A fingerprint of the chain (state root) posted to devnet every 150 blocks | **Live on devnet** | [neuron_settlement](programs/neuron_settlement/README.md), [apps/chain/node](apps/chain/node) |
| The story on Solana | The story's new lines, posted to devnet as a page every hour, in one unbroken line | **Live on devnet** since 2026-12-12 | [neuron_record](programs/neuron_record/README.md), [apps/api/story](apps/api/story/README.md) |
| A bigger model | SmolLM2-1.7B-Instruct, 1.7 billion parameters, on a chain created with room for big models | Built, run on a local chain | [apps/chain/](apps/chain/README.md#big-models), [packages/model/](packages/model/README.md#a-model-in-the-billions) |
| Qwen3 | Qwen3-1.7B and Qwen3-4B-Instruct-2507 (1.7 and 4 billion parameters), on a chain created with room for big and wide models | Qwen3-4B-Instruct-2507 is **Live** on the test network through the model lane since block 4,050,115 (2026-12-18), and in readers' terminals since 2026-12-21. Qwen3-1.7B is built, run on a local chain | [apps/chain/](apps/chain/README.md#wide-models), [packages/model/](packages/model/README.md#qwen3) |
| The model lane's engine | Writes a whole reply in one call, for many conversations at once, on every core of the processor or on a graphics card. Every session byte matches the chain's one-step path on all seven scored models, on both. Qwen3-4B reads a question of 1,827 tokens in about 20 seconds on the laptop's processor and 16 on its graphics, against 760 on the local chain. The engine and the node can share conversations over several cards, or split one model over them. The engine can also check a finished answer in one pass: a 200-word answer from Qwen3-4B in about 2.5 seconds on the laptop's processor, with 0.6 GB of memory | **Live** on the test network since 2026-12-18, as part of the model lane: milestones 1 and 2 of [its design](docs/model-lane.md). Splitting one model over several cards is built, tested on one card opened twice | [packages/model/engine](packages/model/engine/README.md) |
| The model lane | Asking a model is one transaction, and the whole answer is in a later block. The node's engine writes it beside the block loop, and replay and followers run every answer again, and an operator's report says whether it did. On a local chain, Qwen3-4B answered a 32-word question in 4.6 seconds and a follow-up in half a second, and the story and readers' terminals run on it with `--lane` (a story line in 0.1 to 0.4 seconds and one transaction, with SmolLM2-360M) | **Live** on the test network since block 4,047,724 (2026-12-18). Milestones 3 and 4, and the first half of 5, of [the model lane](docs/model-lane.md) | [apps/chain/](apps/chain/README.md#the-model-lane) |
| Checking one answer | `neuron-node check-answer` checks one recorded answer completely, with no copy of the chain and no graphics card. It follows the answer to a checkpoint it reads from Solana, makes sure the model's file is the one the chain names, and reads the text through the model. An answer from Qwen3-4B took about 4 seconds on a laptop, with 0.55 GB of memory, after the 4 GB file was fetched once | **Live**: it checks answers from the test network, tried on one from the live story on 2026-12-29. Steps 1 and 2 of [checking answers](docs/checking-answers.md) | [apps/chain/](apps/chain/README.md#checking-one-answer) |
| Answers written on other machines | `neuron-node write` lets another machine write answers for a node on its own cards. It checks every card when it starts and offers the ones that pass. The node lists the operators' keys that may, reads every answer again on its own cards before a block holds it, never records a wrong one, and gives a key no more work after three. The story's driver passes such a machine's calls on to its node | **Live** on the test network: the operator app for Windows, Mac and Linux is on the [releases page](https://github.com/NeuronNetwork-AI/neuron-network/releases/latest). Step 1 of [outside graphics cards](docs/outside-cards.md) | [apps/chain/](apps/chain/README.md#answers-written-on-other-machines), [the operator package](apps/chain/deploy/operator/README.md) |
| Changing a running chain | A chain that is already running takes the model lane on from a set block, and new models after that, with its history kept. A model is announced with its hash, and every node checks the file before the block that puts it in the chain's state | **Live**: the live chain took the lane on at block 4,047,724 with its history kept, and Qwen3-4B joined it. Sending an announced model's file from any machine, without the key, is built and not on staging yet | [apps/chain/](apps/chain/README.md#adding-a-model) |
| Post-quantum keys | A second signature (ML-DSA-44) beside the usual one, checked by the chain | Built | [apps/chain/sequencer](apps/chain/sequencer), [packages/model-client/pq.ts](packages/model-client/pq.ts) |
| Operators | People who run a node of their own, which makes no blocks. It downloads the chain's programs, model and newest snapshot from a node, runs every block again and stops at the first one that differs, compares itself with the newest checkpoint on Solana, and signs a report once a day. A page lists each operator once the day of its first matching report is over, and shows days and no times | **Live** since 2026-12-16: the story's chain serves operators and takes their reports, and the page is in the site's menu. Reporting once a day, and a page with no times on it, are built and come with the next release | [apps/chain/](apps/chain/README.md#following-a-chain), [apps/api/operators/reports](apps/api/operators/reports), [apps/site/operators](apps/site/operators) |
| Bridge | Moves tokens between Solana and Neuron Network | Built, tested on a local validator | [neuron_bridge](programs/neuron_bridge/README.md), [packages/sdk/src/bridge.ts](packages/sdk/src/bridge.ts) |
| Model scorecard | Every model version measured the same way | Seven models scored | [packages/model/scorecard](packages/model/scorecard/README.md) |

### For readers

| Piece | What it is | Status | Code |
|---|---|---|---|
| The story's record | Every line of the story, in order, for anyone to read and copy | **Live** since 2026-12-05 | [apps/api/append-log](apps/api/append-log/README.md) |
| Reader questions | A reader asks a character a question, signed by their wallet | **Live** since 2026-12-04 | [apps/api/story](apps/api/story/README.md) |
| Reader picks | A reader marks ten of the model's lines, signed by their wallet | **Live** since 2026-12-06 | [apps/api/picks](apps/api/picks/README.md), [apps/site/picks](apps/site/picks) |
| Characters and profiles | A reader's own character is welcomed into the story and stays there, taking turns with the friends (up to three readers' characters play in a chapter). A profile shows what the wallet has done | **Live** since 2026-12-12, sharing a visit since 2026-12-14, staying in the story since 2026-12-16 | [apps/api/profile](apps/api/profile/README.md) |
| Chapter openings | A new chapter begins with the narrator's last line of the one before | **Live** since 2026-12-06 | [apps/api/story](apps/api/story/README.md) |
| Your own terminal | A reader talks to the model in a conversation of their own, on the live story's chain (the site's `/terminal/` page). Since 2026-12-21 it is laid out like a chat app: a sidebar with recent conversations (kept in the reader's browser), a model menu, and for each reply the steps it took on chain | **Live** since 2026-12-15 | [apps/site/terminal](apps/site/terminal), [apps/api/chat](apps/api/chat/README.md) |
| A model for NEURON holders | A model on the terminal's Model list can be kept for wallets that hold NEURON, in any amount or at least a set number of dollars of it from a set time. The wallet signs a message, which costs nothing, and the driver asks Solana what it holds. The story driver makes that check | **Live** since 2026-12-21, with Qwen3-4B-Instruct (any amount until 2026-12-22 14:00 UTC, then $50) | [apps/api/wallet-gate](apps/api/wallet-gate/README.md), [apps/api/deploy](apps/api/deploy/README.md#readers-own-terminals) |
| A developer package | An app lists the test chain's models, asks one a question from its own wallet, reads the words as they are written and gets the answer with its conversation and block. Apps use it from this repo | **Built** | [lane-client](packages/lane-client), [docs page](apps/site/docs/ask-a-model.html) |

### Other programs

| Piece | What it is | Status | Code |
|---|---|---|---|
| Allowance | A spending vault with an owner's rules for an AI assistant. It refuses an address made to look like one of the owner's payees | **Live on devnet** since 2026-12-07 | [neuron_allowance](programs/neuron_allowance/README.md) |
| Spend judge | A model of our own that reads an assistant's payment request and answers approve, ask or block | On devnet, stored and locked. The allowance program there acts on its answer | [packages/model/judge](packages/model/judge/README.md) |
| Wallet check-up | A page where anyone pastes a Solana address and sees fake addresses made to look like ones it pays, and permissions that let someone else move its tokens. Open approvals can be removed with one transaction | Live on neuronnetwork.dev/checkup/ since 2026-12-16. Built and tested with real wallets from mainnet; removing an approval was tested on a local chain, then on mainnet on 2026-12-16 | [checkup](apps/checkup/README.md), [apps/site/checkup](apps/site/checkup) |
| The check | Rules an ordinary wallet saves about its own transactions, such as a weekly limit and who its contacts are. The money stays in the wallet. A wallet app adds the check around each transaction it signs | **Live on devnet** since 2026-12-08 | [neuron_check](programs/neuron_check/README.md), [packages/sdk/src/check.ts](packages/sdk/src/check.ts) |
| The check's judge | Asks the owner before half or more of a wallet's SOL or of a token goes to an address the wallet hasn't dealt with. Built from real drains on Solana mainnet | **Live on devnet** since 2026-12-16 | [neuron_check](programs/neuron_check/README.md#the-judge), [packages/model/judge/transfers](packages/model/judge/transfers/README.md) |
| Receipts | A record of what an assistant did that can be proven later | Built, tested on a local validator | [neuron_receipts](programs/neuron_receipts/README.md) |

### Rolling out

- **Private mode.** A question is answered off the chain by two approved machines, and the chain records its fingerprint. The answer can be proven to come from the model, without showing what was asked.

### Next

The [Roadmap](https://neuronnetwork.dev/docs/roadmap/) gives the order.

- Deposits in SOL, USDC or NEURON, and payment for questions.
- Big open-weight models, of 30 to 60 billion parameters, on data-center graphics cards as well as home ones.
- Sealed machines, checked on Solana, for scrubbed and private questions.
- Apps and wallets on Solana that ask and get the answer back, with every answer checked against a checkpoint on Solana.
- Fraud proofs: anyone can prove a wrong checkpoint or a wrong answer on Solana.
- More block producers, taking turns, open to anyone with a deposit.
- Scrubbed and private questions, encrypted on the user's device.
- An outside audit, then Neuron Network's main network, with a target of January to March 2027.
- An LLM of our own, stored and run on Neuron Network.

## Repository layout

| Folder | What's in it |
|---|---|
| [apps/](apps/README.md) | What runs or ships on its own: neuronnetwork.dev's pages ([web](apps/web/README.md)), the pictures, data and web server settings they use ([site](apps/site/README.md)), the server behind it ([api](apps/api/README.md)), Neuron Network's sequencer, its node (`neuron-node`) and the programs in its first block, `neuron_llm` among them ([chain](apps/chain/README.md)), and the wallet check-up's server ([checkup](apps/checkup/README.md)) |
| [packages/](packages/README.md) | Code that others build on: the language model, with its math, its engine, and the tools and scripts that convert, score, deploy and check models ([model](packages/model/README.md)), asking the chain's models a question ([lane-client](packages/lane-client/README.md)), driving the model's program ([model-client](packages/model-client/README.md)), locking a private question for sealed machines, not in use yet ([private-question](packages/private-question/README.md)), the clients for the Solana programs ([sdk](packages/sdk/README.md)) and the plugin for Neuron Agent ([agent-plugin](packages/agent-plugin/README.md)) |
| [programs/](programs) | Anchor programs for Solana: [allowance](programs/neuron_allowance/README.md), [check](programs/neuron_check/README.md), [receipts](programs/neuron_receipts/README.md), [settlement](programs/neuron_settlement/README.md), [bridge](programs/neuron_bridge/README.md), [record](programs/neuron_record/README.md) |
| [deploy/](deploy/README.md) | The three Dockerfiles Railway builds, and how the services run. Every other deploy file is with its app |
| [tests/](tests/README.md) | Tests for the Solana programs and the plugin, run on a local validator, and for the SDK and the site's pages, which need none |
| [docs/](docs/README.md) | The brand board, the README's pictures, the model lane's designs and the planning notes from November 2026 |
| [scripts/](scripts) | Tools, among them the ones that write the tests table below and the program reference for the docs |
| [LICENSES/](LICENSES) | The licenses of the models and code from others that we pass on |

## Tests

<!-- tests:start (written by scripts/test-table.mts, don't edit by hand) -->
| Suite | Where | Tests | Run it with | On GitHub |
|---|---|---|---|---|
| Solana programs and the agent plugin, on a local validator | `tests/` | 138 | `anchor test` | No |
| The SDK and the agent plugin, without a validator | `tests/unit/` | 202 | `npm run sdk:test` | Yes |
| The site's pages, in a small fake browser | `tests/site/` | 308 | `npm run site:test` | Yes |
| The site's pages in React | `apps/web/` | 672 | `npm run web:test` | Yes |
| Solana programs, unit tests | `programs/` | 72 | `cargo test` | Yes |
| The rollup's sequencer | `apps/chain/sequencer/` | 196 (7 only run when asked for) | `npm run chain:test` | Yes |
| The rollup's node | `apps/chain/node/` | 865 (1 only run when asked for) | `npm run chain:test` | Yes |
| The model's math | `packages/model/core/` | 153 | `npm run model:test` | Yes |
| The model lane's engine | `packages/model/engine/` | 77 | `npm run model:test` | Yes |
| The machine that answers private questions | `packages/model/private-machine/` | 43 | `npm run model:test` | Yes |
| The API server | `apps/api/`, `packages/` | 1999 | `npm run api:test` | Yes |
| Publishing a release | `scripts/release/` | 10 | `npm run release:test` | Yes |
| The story replay | `packages/model/scripts/` | 23 | `npm run model:replay:test` | Yes |
| The wallet check-up | `apps/checkup/` | 87 (1 only run when asked for) | `npm run checkup:test` | Yes |
| The browser extension, in Chrome | `apps/extension/` | 19 | `npm run extension:test` | Yes |
| **All** | | **4864** | | |
<!-- tests:end -->

Every suite last passed in full on 2026-12-08, on one machine. Each test added since then passed the day it was added, on 2026-12-15 the rollup's, the model's and the terminal's suites passed again on Agave 4.4.2, on 2026-12-16 the rollup's and the engine's passed again with the model lane, and on 2026-12-17 the rollup's, the engine's and the terminal's passed again with models added to a running chain, models spread over several cards, and answers checked one at a time, and on 2026-12-18 the rollup node's, the engine's and the terminal's passed again with answers written on other machines. The counts come from the code (`npm run readme:tests`).

The rollup and model suites run the program files in `apps/chain/target/deploy`, not the source. Rebuild them first (`anchor build`, `npm run chain:build-programs`, `npm run model:build-programs`), or an old build fails tests the code would pass. A file's date doesn't show which source it was built from: `apps/api/deploy/neuron_llm_rollup.so` is an old build kept for the live service, and a copy of it in `apps/chain/target/deploy` fails tests whatever its date.

Checked by scripts of their own:

| What | Run it with |
|---|---|
| Post-quantum key formats, without a chain | `node packages/model-client/tests/pq.test.ts` (on GitHub) |
| Post-quantum keys against a real node | `node packages/model-client/tests/pq.chain.test.ts` |
| A whole story on a local node, compared with the same story on an ordinary computer | `node packages/model/scripts/story-check.ts` |
| Real Solana clients (web3.js, spl-token, Anchor) against the node | `npm run chain:smoke` |
| Checkpoints on a local validator | `npm run chain:settlement-e2e` |
| A deposit and a withdrawal through the bridge, end to end | `npm run chain:bridge-e2e` |

The push checks are the type check, the API server's tests, the SDK's and the plugin's tests, the site's page tests, the story replay's tests, the wallet check-up's tests, the post-quantum format check, the tests table check and the Rust formatting check ([checks.yml](.github/workflows/checks.yml)). They take a few seconds, and GitHub runs them on every pull request and every push to `main` or `staging`.

GitHub also runs the Rust suites on every push to `main` or `staging`, and on a pull request that changes files they read: the Solana programs' unit tests ([programs.yml](.github/workflows/programs.yml)), the model's tests ([model.yml](.github/workflows/model.yml)) and the rollup's ([rollup.yml](.github/workflows/rollup.yml)). In the same way it runs the API server's tests again with the node and the models built ([api.yml](.github/workflows/api.yml)), because the push checks skip the ones that start a real server. The tests that need a graphics card are skipped there. Before merging, run the validator suites and the scripts above that your change touches. GitHub runs the first script, the post-quantum key formats, with the push checks.

On every pull request, every push to `main` or `staging` and once a day, GitHub also looks up every Rust dependency in the public list of known flaws ([advisories.yml](.github/workflows/advisories.yml), [how it works](docs/testing.md#known-flaws-in-the-rust-dependencies)).

## Read more

- [The docs](https://neuronnetwork.dev/docs), with [how it works](https://neuronnetwork.dev/docs/how-it-works/) and [the roadmap](https://neuronnetwork.dev/docs/roadmap/).
- [Issue #144](https://github.com/NeuronNetwork-AI/neuron-network/issues/144), the full plan, ticket by ticket.
- The designs for the model lane ([model-lane.md](docs/model-lane.md)), checking answers ([checking-answers.md](docs/checking-answers.md)) and outside graphics cards ([outside-cards.md](docs/outside-cards.md)).
- [The chain's README](apps/chain/README.md), for following the chain, checking an answer, writing answers on a graphics card or running a chain of your own.

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/NeuronNetwork-AI/neuron-network/issues). [CONTRIBUTING.md](CONTRIBUTING.md) covers branches, commit messages, what to run before a pull request and when to update the tables above.

Please report a security problem privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## License

The code in this repo is under the [Apache License 2.0](LICENSE). The models and files we didn't write keep their own licenses, listed in [NOTICE](NOTICE) and [LICENSES/](LICENSES). The license doesn't let anyone use the Neuron Network name or logo.
