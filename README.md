<p align="center">
  <a href="https://neuronnetwork.dev"><img src="docs/readme/banner.jpg" alt="Neuron Network banner" width="100%"></a>
</p>

<p align="center">
  <a href="https://neuronnetwork.dev"><img src="docs/brand/neuron-mark.svg" alt="Neuron Network" width="80"></a>
</p>

<h1 align="center">Neuron Network</h1>

<p align="center"><strong>A blockchain built to run large language models.</strong></p>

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
> Neuron Network is in development. The model on Solana has been on Solana's main network since 2026-12-15. Everything else on Solana is on its test network (devnet), and Neuron Network is a chain we run on our own servers. Nothing here has had an outside audit.

## About

Neuron Network is our chain built for AI, an SVM rollup. Solana programs run on it unchanged, and it does the model's heavy math directly on the hardware, so it can run a model more than 1,000 times bigger than the one on Solana. Four characters have been writing a story on it, day and night, since November 23, 2026.

A small model runs entirely on Solana, and every word it writes is chosen on chain. Its parameters are stored in Solana accounts and locked, and a Solana program does the math with whole numbers only, so anyone who runs a story again gets the same words. That lets a story be checked against the model that wrote it.

## How it works

1. **The model is stored on chain.** A language model is a large set of parameters learned in training. Ours is written into Solana accounts and then locked, so nobody can swap it.
2. **A transaction gives the program the words so far.** The program is `neuron_llm`. The words can be the start of a story or a question for a character.
3. **The program chooses the next word, then the one after.** It multiplies and adds the model's parameters in small steps, one transaction after another. On Solana a word takes a few transactions. The first story on Solana's main network is 65 words long and took 276.
4. **The same model always writes the same words.** The math gives the same answer on any computer. We ran the first story again on an ordinary computer and got the same 65 words, and `npm run model:replay` lets anyone do the same.

## Architecture

<p align="center">
  <img src="docs/readme/architecture.png" alt="Neuron Network's architecture. On the left, Solana: neuron_llm's bytecode build with the 260,000-parameter model locked on mainnet, and on devnet neuron_record, which keeps the live story, and neuron_settlement, which keeps Neuron Network's fingerprint. On the right, our servers: the story driver, which readers reach through neuronnetwork.dev, and Neuron Network, our chain, made of neuron-node, the sequencer and neuron_llm's sol_infer build with SmolLM2-360M-Instruct. The driver sends transactions to the chain and gets words back, posts a story page to devnet every hour, and the chain posts its fingerprint every 150 blocks. Both builds of neuron_llm come from one Rust crate, neuron-llm-core." width="100%">
</p>

One program, `neuron_llm`, stores a model, locks it and writes every word. It is built twice from the same source. The bytecode build runs on Solana, where a transaction can only do so much math, so the model there is small, about 260,000 parameters. The `sol_infer` build runs on Neuron Network, which hands the model's matrix math to native code. That is how the characters in the live story run on SmolLM2-360M-Instruct, Hugging Face's model with 362 million parameters. Both builds, the chain's native calls and the replay tool share one Rust crate, `neuron-llm-core`, which does the math in whole numbers only, so the same model writes the same words on any computer.

| Part | What it does | Code |
|---|---|---|
| `neuron-llm-core` | The model's forward pass in whole numbers, written once and compiled into the program, the sequencer and the tools that run on your computer | [packages/model/core](packages/model/core) |
| `neuron_llm` | The program. It writes a model into accounts and locks it with its SHA-256, opens a session account for each story, and moves the session on one `Step` transaction at a time | [apps/chain/programs/neuron_llm](apps/chain/programs/neuron_llm) |
| Sequencer | Runs Solana transactions on Anza's `solana-svm`, the engine inside Solana's validator, and adds the `sol_infer` calls: a matrix product, an attention head, a whole layer, and the step that picks the next word | [apps/chain/sequencer](apps/chain/sequencer) |
| `neuron-node` | Makes blocks (every 400 ms by default; the live chain makes about two a second), answers Solana's JSON-RPC, keeps every block and snapshots, and can replay the chain from its first block | [apps/chain/node](apps/chain/node) |
| Story driver | Runs the live story. Each turn it asks a character a question, such as "What does Ben say to Lily?", or passes on a reader's question, and sends the transactions that write the answer | [apps/terminal/server.cjs](apps/terminal/server.cjs) |
| `neuron_settlement` | Keeps Neuron Network's fingerprint (state root) on devnet, posted every 150 blocks | [programs/neuron_settlement](programs/neuron_settlement/README.md) |
| `neuron_record` | Keeps the live story on devnet, a page about every hour, each page chained by hash to the one before | [programs/neuron_record](programs/neuron_record/README.md) |
| neuronnetwork.dev | Static pages with no build step. `/feed` and the explorer's read-only `/rpc` go to the story driver's server | [apps/site/](apps/site/README.md), [deploy/](deploy/README.md) |

On Solana, anyone can check a story: the program, the locked model and every transaction are public, and `npm run model:replay` runs the story again. On Neuron Network, we run the only sequencer and its blocks stay on our servers, so a checkpoint is our claim, and nobody can challenge one yet. [Not yet](#not-yet) lists what is still missing.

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
- **Mark the good lines.** At [neuronnetwork.dev/picks](https://neuronnetwork.dev/picks) you get ten of the model's lines and mark each one good, not good or not sure.
- **Follow the build** on [X](https://x.com/NeuronNetworkAI).

Your wallet signs a character, a question or a set of picks as a message. That is free and moves no funds. What you send and the wallet address that signed it are public, and nothing is paid for them.

## Project status

Checked on 2026-12-17. **Live** means it is running where the row says. **Built** means the code and its tests are in this repo, and it isn't deployed or switched on. What comes next is on the [Roadmap](https://neuronnetwork.dev/docs/roadmap/).

### The model and the chain

| Piece | What it is | Status | Code |
|---|---|---|---|
| The model on Solana | stories260K, 260,000 parameters in one locked account | **Live on mainnet** since 2026-12-15 (program locked since 2026-12-16), and on devnet | [packages/model/](packages/model/README.md), [neuron_llm](apps/chain/programs/neuron_llm) |
| Neuron Network | A rollup with one sequencer, built on Anza's `solana-svm`, with `sol_infer` calls for the model's math | **Live** as a test network on our servers since 2026-11-23 | [apps/chain/](apps/chain/README.md) |
| Agave 4.4 engine | The chain's engine moved from Agave 3.0.13 to 4.4.2. It keeps 3.0.13's runtime features, so blocks made on the old engine replay the same, and it also loads programs in sBPFv3, the format Solana takes now | Live: the live chain runs 4.4.2 since 2026-12-16 | [apps/chain/](apps/chain/README.md) |
| The live story | Lily, Ben, Max and a narrator, on SmolLM2-360M-Instruct | **Live** | [apps/terminal/server.cjs](apps/terminal/server.cjs), [its deploy guide](apps/terminal/deploy/README.md) |
| Checkpoints | A fingerprint of the chain (state root) posted to devnet every 150 blocks | **Live on devnet** | [neuron_settlement](programs/neuron_settlement/README.md), [apps/chain/node](apps/chain/node) |
| The story on Solana | The story's new lines, posted to devnet as a page every hour, in one unbroken line | **Live on devnet** since 2026-12-12 | [neuron_record](programs/neuron_record/README.md), [apps/terminal/story](apps/terminal/story/README.md) |
| A bigger model | SmolLM2-1.7B-Instruct, 1.7 billion parameters, on a chain created with room for big models | Built. Local chain only | [apps/chain/](apps/chain/README.md#big-models), [packages/model/](packages/model/README.md#a-model-in-the-billions) |
| Qwen3 | Qwen3-1.7B and Qwen3-4B-Instruct-2507 (1.7 and 4 billion parameters), on a chain created with room for big and wide models | Built. Local chain only | [apps/chain/](apps/chain/README.md#wide-models), [packages/model/](packages/model/README.md#qwen3) |
| The model lane's engine | Writes a whole reply in one call, for many conversations at once, on every core of the processor or on a graphics card. Every session byte matches the chain's one-step path on all seven scored models, on both. Qwen3-4B reads a question of 1,827 tokens in about 20 seconds on the laptop's processor and 16 on its graphics, against 760 on the local chain. The engine and the node can share conversations over several cards, or split one model over them. The engine can also check a finished answer in one pass: a 200-word answer from Qwen3-4B in about 2.5 seconds on the laptop's processor, with 0.6 GB of memory | Built. Milestones 1 and 2 of [the model lane](docs/model-lane.md). Several cards tested on one card opened twice | [packages/model/engine](packages/model/engine/README.md) |
| The model lane | Asking a model is one transaction, and the whole answer is in a later block. The node's engine writes it beside the block loop, and replay and followers run every answer again, and an operator's report says whether it did. On a local chain, Qwen3-4B answered a 32-word question in 4.6 seconds and a follow-up in half a second, and the story and readers' terminals run on it with `--lane` (a story line in 0.1 to 0.4 seconds and one transaction, with SmolLM2-360M) | Built. Local chain only. Milestones 3 and 4, and the first half of 5, of [the model lane](docs/model-lane.md) | [apps/chain/](apps/chain/README.md#the-model-lane) |
| Checking one answer | `neuron-node check-answer` checks one recorded answer completely, with no copy of the chain and no graphics card. It follows the answer to a checkpoint it reads from Solana, makes sure the model's file is the one the chain names, and reads the text through the model. An answer from Qwen3-4B took about 4 seconds on a laptop, with 0.55 GB of memory, after the 4 GB file was fetched once | Built. Local chain only. Steps 1 and 2 of [checking answers](docs/checking-answers.md) | [apps/chain/](apps/chain/README.md#checking-one-answer) |
| Answers written on other machines | `neuron-node write` lets another machine write answers for a node on its own cards. It checks every card when it starts and offers only those that pass. The node lists the operators' keys that may, reads every answer again on its own cards before a block holds it, never records a wrong one, and gives a key no more work after three. With the small test model, two machines wrote for a local chain, one on the processor and one on the laptop's card. The story's driver passes such a machine's calls on to its node, and with the story's model a second process wrote every answer of a local story | Built. Local chains only, on one laptop. Step 1 of [outside graphics cards](docs/outside-cards.md) | [apps/chain/](apps/chain/README.md#answers-written-on-other-machines) |
| Changing a running chain | A chain that is already running takes the model lane on from a set block, and new models after that, with its history kept. A model is announced with its hash, and every node checks the file before the block that puts it in the chain's state. Rehearsed on a local chain made by the older node: the story went on, and Qwen3-4B joined it and answered | Built. Local chain only | [apps/chain/](apps/chain/README.md#adding-a-model) |
| Post-quantum keys | A second signature (ML-DSA-44) beside the usual one, checked by the chain | Built. Off on the live chain | [apps/chain/sequencer](apps/chain/sequencer), [packages/model-client/pq.cjs](packages/model-client/pq.cjs) |
| Operators | People who run a node of their own, which makes no blocks. It downloads the chain's programs, model and newest snapshot from a node, runs every block again and stops at the first one that differs, compares itself with the newest checkpoint on Solana, and signs a report every ten minutes. A page lists each operator once three of its reports have matched our blocks | **Live** on our servers since 2026-12-16: the story's chain serves operators and takes their reports, and the page is in the site's menu. One node followed it from one computer and matched every block and Solana's checkpoint | [apps/chain/](apps/chain/README.md#following-a-chain), [apps/terminal/operators/operators.cjs](apps/terminal/operators/operators.cjs), [apps/site/operators](apps/site/operators) |
| Bridge | Moves tokens between Solana and Neuron Network | Built. Local validator only | [neuron_bridge](programs/neuron_bridge/README.md), [packages/sdk/src/bridge.ts](packages/sdk/src/bridge.ts) |
| Model scorecard | Every model version measured the same way | Seven models scored | [packages/model/scorecard](packages/model/scorecard/README.md) |

### For readers

| Piece | What it is | Status | Code |
|---|---|---|---|
| The story's record | Every line of the story, in order, for anyone to read and copy | **Live** since 2026-12-05 | [apps/terminal/record](apps/terminal/record/README.md) |
| Reader questions | A reader asks a character a question, signed by their wallet | **Live** since 2026-12-04 | [apps/terminal/story](apps/terminal/story/README.md) |
| Reader picks | A reader marks ten of the model's lines, signed by their wallet | **Live** since 2026-12-06 | [apps/terminal/picks](apps/terminal/picks/README.md), [apps/site/picks](apps/site/picks) |
| Characters and profiles | A reader's own character is welcomed into the story and stays there, taking turns with the friends (up to three readers' characters play in a chapter). A profile shows what the wallet has done | **Live** since 2026-12-12, sharing a visit since 2026-12-14, staying in the story since 2026-12-16 | [apps/terminal/profile](apps/terminal/profile/README.md) |
| Chapter openings | A new chapter begins with the narrator's last line of the one before | **Live** since 2026-12-06 | [apps/terminal/story](apps/terminal/story/README.md) |
| Your own terminal | A reader talks to the model in a conversation of their own, on the live story's chain (the site's `/terminal/` page). Since 2026-12-21 it is laid out like a chat app: a sidebar with recent conversations (kept in the reader's browser), a model menu, and for each reply the steps it took on chain | **Live** since 2026-12-15 | [apps/site/terminal](apps/site/terminal), [apps/terminal/chat/chats.cjs](apps/terminal/chat/chats.cjs) |
| A model for NEURON holders | A model on the terminal's Model list can be kept for wallets that hold NEURON, in any amount or at least a set number of dollars of it from a set time. The wallet signs a message, which costs nothing, and the driver asks Solana what it holds. The check is the driver's, not the chain's | **Live** since 2026-12-21, with Qwen3-4B-Instruct (any amount until 2026-12-22 14:00 UTC, then $50) | [apps/terminal/access](apps/terminal/access/README.md), [apps/terminal/deploy](apps/terminal/deploy/README.md#readers-own-terminals) |
| Private messages | A reader can turn on Private on their terminal. The message then isn't written on the chain: two operators' machines from a list the team keeps write the answer, it has to be the same on both, and only the reader gets it, with a receipt (a salted fingerprint) that lets them prove the answer later | Built. Off on the live chain. Tried only in the tests, with stand-ins for the machines | [apps/terminal/private](apps/terminal/private/README.md), [apps/terminal/deploy](apps/terminal/deploy/README.md#private-chats) |
| A developer package | An app lists the test chain's models, asks one a question from its own wallet, reads the words as they are written and gets the answer with its conversation and block (test network only; not published to a registry) | **Built** | [lane-client](packages/lane-client), [docs page](apps/site/docs/ask-a-model.html) |

### Other programs

| Piece | What it is | Status | Code |
|---|---|---|---|
| Allowance | A spending vault with an owner's rules for an AI assistant. It refuses an address made to look like one of the owner's payees | **Live on devnet** since 2026-12-07 | [neuron_allowance](programs/neuron_allowance/README.md) |
| Spend judge | A small model of our own that reads an assistant's payment request and answers approve, ask or block | On devnet, stored and locked. The allowance program there acts on its answer | [packages/model/judge](packages/model/judge/README.md) |
| Wallet check-up | A page where anyone pastes a Solana address and sees fake addresses made to look like ones it pays, and permissions that let someone else move its tokens. Open approvals can be removed with one transaction | Live on neuronnetwork.dev/checkup/ since 2026-12-16. Built and tested with real wallets from mainnet; removing an approval was tested on a local chain, then on mainnet on 2026-12-16 | [checkup](apps/checkup/README.md), [apps/site/checkup](apps/site/checkup) |
| The check | Rules an ordinary wallet saves about its own transactions, such as a weekly limit and who its contacts are. The money stays in the wallet | **Live on devnet** since 2026-12-08. No wallet app adds it yet | [neuron_check](programs/neuron_check/README.md), [packages/sdk/src/check.ts](packages/sdk/src/check.ts) |
| The check's judge | Asks the owner before half or more of a wallet's SOL or of a token goes to an address the wallet hasn't dealt with. Built from real drains on Solana mainnet | **Live on devnet** since 2026-12-16. No wallet app adds it yet | [neuron_check](programs/neuron_check/README.md#the-judge), [packages/model/judge/transfers](packages/model/judge/transfers/README.md) |
| Receipts | A record of what an assistant did that can be proven later | Built. Local validator only | [neuron_receipts](programs/neuron_receipts/README.md) |

### Not yet

- Only the model on Solana is on Solana's main network, and nothing has had an outside audit. Since 2026-12-16 nobody can change its program there, including us, so a bug found later can't be fixed at that address.
- We run Neuron Network's only sequencer. Since 2026-12-16 anyone can follow the live chain with a node of their own and run every block again, but nobody else makes blocks.
- An operator's report shows which key signed it, not that the computer ran the blocks. The values in a report are public, so an operator could copy them. Operators can't stop a block either. They can only say one differs, and nothing checks that claim, so the page marks it not confirmed.
- Linking a machine to a wallet is for the test network only. The card check runs on the lender's own machine, so it is the lender's word.
- A checkpoint is our claim. Nobody can challenge one, because fraud proofs aren't built.
- The chain doesn't check a reader's wallet signature. Our server does.
- The check only runs when the app that signs adds it. It doesn't stop someone who has the wallet's key.
- The 1.7-billion model can't move to the live chain. A chain gets room for big models when it is created.
- Post-quantum keys are off. The Solana side (checkpoints, program upgrades) uses Solana's ordinary keys.
- A character's name is checked against a list of words, and no list catches everything.
- Everything written to the chain is public, including readers' questions and the characters' answers. Private messages, which aren't written there, are built and off. What the two machines do with a private message is their operators' word: nothing checks yet that they run software that keeps nothing, and a private answer's receipt is kept by our server, not on the chain.

## Build and run

You need:

- Rust 1.89.0 (pinned in `rust-toolchain.toml`)
- Solana CLI 3.0.x, and 4.3 or newer to deploy to devnet, testnet or mainnet ([why](programs/neuron_allowance/README.md#on-devnet))
- Anchor 0.32.1
- Node 22

```bash
npm ci
anchor build                      # the Solana programs
npm run chain:build-programs      # the rollup's demo program
npm run model:fetch               # the small models, checked against pinned SHA-256 sums
npm run model:build-programs      # neuron_llm, for Solana and for the rollup
```

```bash
npm run site                      # the site at http://localhost:4173
npm run chain:node                # a local Neuron Network node, RPC at http://127.0.0.1:8999
npm run model:live -- --prompt "Once upon a time"  # a story from a throwaway local node
npm run model:replay              # the first story on Solana, read from devnet and run again here
npm run terminal -- --model smollm2-360m-instruct  # the characters, locally (see packages/model/README.md first)
```

After changing a program, `npm run sync-idl` refreshes the interface files in `packages/sdk/idl` and `apps/site/explorer/idl`. `anchor test` does that by itself.

## Repository layout

| Folder | What's in it |
|---|---|
| [apps/](apps/README.md) | What runs or ships on its own: neuronnetwork.dev ([site](apps/site/README.md)), the server behind it ([terminal](apps/terminal/README.md)), Neuron Network's sequencer, its node (`neuron-node`) and the programs in its first block, `neuron_llm` among them ([chain](apps/chain/README.md)), and the wallet check-up's server ([checkup](apps/checkup/README.md)) |
| [packages/](packages/README.md) | Code that others build on: the language model, with its math, its engine, and the tools and scripts that convert, score, deploy and check models ([model](packages/model/README.md)), asking the chain's models a question ([lane-client](packages/lane-client/README.md)), driving the model's program ([model-client](packages/model-client/README.md)), the clients for the Solana programs ([sdk](packages/sdk/README.md)) and the plugin for Neuron Agent ([agent-plugin](packages/agent-plugin/README.md)) |
| [programs/](programs) | Anchor programs for Solana: [allowance](programs/neuron_allowance/README.md), [check](programs/neuron_check/README.md), [receipts](programs/neuron_receipts/README.md), [settlement](programs/neuron_settlement/README.md), [bridge](programs/neuron_bridge/README.md), [record](programs/neuron_record/README.md) |
| [deploy/](deploy/README.md) | The three Dockerfiles Railway builds, and how the services run. Every other deploy file is with its app |
| [tests/](tests/README.md) | Tests for the Solana programs and the plugin, run on a local validator, and for the SDK and the site's pages, which need none |
| [docs/](docs/README.md) | The brand board, the README's pictures and the planning notes from November 2026 |
| [scripts/](scripts) | Small tools: the program reference for the docs and the tests table below |
| [LICENSES/](LICENSES) | The licenses of the models and code from others that we pass on |

## Tests

<!-- tests:start (written by scripts/test-table.cjs, don't edit by hand) -->
| Suite | Where | Tests | Run it with | On GitHub |
|---|---|---|---|---|
| Solana programs and the agent plugin, on a local validator | `tests/` | 138 | `anchor test` | No |
| The SDK and the agent plugin, without a validator | `tests/unit/` | 202 | `npm run sdk:test` | Yes |
| The site's pages, in a small fake browser | `tests/site/` | 293 | `npm run site:test` | Yes |
| Solana programs, unit tests | `programs/` | 72 | `cargo test` | Yes |
| The rollup's sequencer | `apps/chain/sequencer/` | 189 (7 only run when asked for) | `npm run chain:test` | Yes |
| The rollup's node | `apps/chain/node/` | 617 (1 only run when asked for) | `npm run chain:test` | Yes |
| The model's math | `packages/model/core/` | 128 | `npm run model:test` | Yes |
| The model lane's engine | `packages/model/engine/` | 57 | `npm run model:test` | Yes |
| The terminal's driver | `apps/terminal/`, `packages/` | 861 | `npm run terminal:test` | Yes |
| The story replay | `packages/model/scripts/replay.test.cjs` | 21 | `npm run model:replay:test` | Yes |
| The wallet check-up | `apps/checkup/` | 84 (1 only run when asked for) | `npm run checkup:test` | Yes |
| **All** | | **2662** | | |
<!-- tests:end -->

Every suite last passed in full on 2026-12-08, on one machine. Each test added since then passed the day it was added, on 2026-12-15 the rollup's, the model's and the terminal's suites passed again on Agave 4.4.2, on 2026-12-16 the rollup's and the engine's passed again with the model lane, and on 2026-12-17 the rollup's, the engine's and the terminal's passed again with models added to a running chain, models spread over several cards, and answers checked one at a time, and on 2026-12-18 the rollup node's, the engine's and the terminal's passed again with answers written on other machines. The counts come from the code (`npm run readme:tests`).

The rollup and model suites run the program files in `apps/chain/target/deploy`, not the source. Rebuild them first (`anchor build`, `npm run chain:build-programs`, `npm run model:build-programs`), or an old build fails tests the code would pass. A file's date doesn't show which source it was built from: `apps/terminal/deploy/neuron_llm_rollup.so` is an old build kept for the live service, and a copy of it in `apps/chain/target/deploy` fails tests whatever its date.

Checked by scripts of their own:

| What | Run it with |
|---|---|
| Post-quantum key formats, without a chain | `node packages/model-client/pq.test.cjs` (on GitHub) |
| Post-quantum keys against a real node | `node packages/model-client/pq.chain.test.cjs` |
| A whole story on a local node, compared with the same story on an ordinary computer | `node packages/model/scripts/story-check.cjs` |
| Real Solana clients (web3.js, spl-token, Anchor) against the node | `npm run chain:smoke` |
| Checkpoints on a local validator | `npm run chain:settlement-e2e` |
| A deposit and a withdrawal through the bridge, end to end | `npm run chain:bridge-e2e` |

The push checks are the type check, the terminal's tests, the SDK's and the plugin's tests, the site's page tests, the story replay's tests, the wallet check-up's tests, the post-quantum format check, the tests table check and the Rust formatting check ([checks.yml](.github/workflows/checks.yml)). They take a few seconds, and GitHub runs them on every pull request and every push to `main` or `staging`.

GitHub also runs the Rust suites on every push to `main` or `staging`, and on a pull request that changes files they read: the Solana programs' unit tests ([programs.yml](.github/workflows/programs.yml)), the model's tests ([model.yml](.github/workflows/model.yml)) and the rollup's ([rollup.yml](.github/workflows/rollup.yml)). In the same way it runs the terminal's tests again with the node and the models built ([terminal.yml](.github/workflows/terminal.yml)), because the push checks skip the ones that start a real server. The tests that need a graphics card are skipped there. The validator suites and the scripts above aren't on GitHub, apart from the post-quantum key formats, so run the ones your change touches before merging.

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/NeuronNetwork-AI/neuron-network/issues). [CONTRIBUTING.md](CONTRIBUTING.md) covers branches, commit messages, what to run before a pull request and when to update the tables above.

Please report a security problem privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## License

The code in this repo is under the [Apache License 2.0](LICENSE). The models and files we didn't write keep their own licenses, listed in [NOTICE](NOTICE) and [LICENSES/](LICENSES). The license doesn't let anyone use the Neuron Network name or logo.
