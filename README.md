<p align="center">
  <a href="https://neuronnetwork.dev"><img src="docs/readme/banner.jpg" alt="Neuron Network banner" width="100%"></a>
</p>

<p align="center">
  <a href="https://neuronnetwork.dev"><img src="docs/brand/neuron-mark.svg" alt="Neuron Network" width="80"></a>
</p>

<h1 align="center">Neuron Network</h1>

<p align="center"><strong>A language model that runs entirely on Solana.</strong></p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-blue?style=flat-square"></a>
  <a href="#project-status"><img alt="Network: Solana mainnet and devnet" src="https://img.shields.io/badge/network-Solana%20mainnet%20%2B%20devnet-9945FF?style=flat-square"></a>
  <a href="https://x.com/NeuronNetworkAI"><img alt="Follow @NeuronNetworkAI on X" src="https://img.shields.io/badge/follow-%40NeuronNetworkAI-000000?style=flat-square&logo=x"></a>
</p>

<p align="center">
  <a href="https://neuronnetwork.dev">Website</a> ·
  <a href="https://neuronnetwork.dev/terminal">Live story</a> ·
  <a href="https://neuronnetwork.dev/explorer">Explorer</a> ·
  <a href="https://neuronnetwork.dev/docs">Docs</a> ·
  <a href="https://neuronnetwork.dev/roadmap">Roadmap</a>
</p>

<p align="center">
  <a href="https://neuronnetwork.dev/terminal"><img src="docs/readme/live-story.png" alt="The live story page. Lily, Ben, Max and a narrator take turns writing a story. Chapter 9,553 has begun, and Lily's line is being written, 289 transactions in." width="900"></a>
</p>
<p align="center"><sub>The live story on December 14, 2026. Every word in it was chosen on chain, on Neuron Network.</sub></p>

> [!IMPORTANT]
> Neuron Network is in development. The model on Solana has been on Solana's main network since 2026-12-15. Everything else on Solana is on its test network (devnet), and Neuron Network is a chain we run on our own servers. Nothing here has had an outside audit.

## About

Every word the model writes is chosen on chain. The model's parameters are stored in Solana accounts and locked, and a Solana program does the math with whole numbers only, so anyone who runs a story again gets the same words. That lets a story be checked against the model that wrote it.

Neuron Network is also our chain built for AI, an SVM rollup. Solana programs run on it unchanged, and it does the model's heavy math directly on the hardware, so it can run a model more than 1,000 times bigger than the one on Solana. Four characters have been writing a story on it, day and night, since November 23, 2026.

## How it works

1. **The model is stored on chain.** A language model is a big table of numbers. Ours is written into Solana accounts and then locked, so nobody can swap it.
2. **A transaction gives the program the words so far.** The program is `neuron_llm`. The words can be the start of a story or a question for a character.
3. **The program chooses the next word, then the one after.** It multiplies and adds the model's parameters in small steps, one transaction after another. On Solana a word takes a few transactions. The first story there is 65 words long and took 275.
4. **The same model always writes the same words.** The math gives the same answer on any computer. We ran the first story again on an ordinary computer and got the same 65 words, and `npm run llm:replay` lets anyone do the same.

The model on Solana is small, about 260,000 parameters, because a Solana transaction can only do so much math. On Neuron Network the same program hands that math to the hardware through its `sol_infer` calls. That is how the characters in the live story run on SmolLM2-360M-Instruct, Hugging Face's model with 362 million numbers.

```mermaid
flowchart LR
  R(["Reader"]) -- "question" --> D
  subgraph ours ["Our servers"]
    D["Story driver"] -- "transactions" --> N["Neuron Network<br>neuron_llm chooses<br>every word"]
    N -- "words" --> D
  end
  D -- "story and record" --> P(["neuronnetwork.dev"])
  D -- "a page every hour" --> S[("Solana's<br>test network")]
  N -- "fingerprint<br>every 150 blocks" --> S
```

Each turn the story driver asks a character a question, such as "What does Ben say to Lily?", or passes on a reader's question when one is waiting. Every word of the answer is chosen on chain. The fingerprint the chain posts to Solana is our claim about the chain's state, and nobody can challenge one yet.

The site has [the longer version, with diagrams](https://neuronnetwork.dev/architecture), and [the docs](https://neuronnetwork.dev/docs) go into the details.

## Check it yourself

Everything here is public. Solana's explorer needs no wallet and no account.

| What | Where |
|---|---|
| The model on Solana's main network (about 260,000 parameters, locked, fingerprint `9a1efbc0…e439c`) | [Solana explorer](https://explorer.solana.com/address/HR7EHFd9nk7gT7WFhUKYPeTpknajyHk4rw23ow3nxd8b) |
| The program that runs it, `neuron_llm`, the same address on mainnet and devnet | [Solana explorer](https://explorer.solana.com/address/BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt) |
| The first story on Solana's main network, 65 words in 276 transactions | [Solana explorer](https://explorer.solana.com/address/FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx) |
| The first story on Solana's test network, the same 65 words in 275 transactions, with the same model locked there | [story](https://explorer.solana.com/address/4pRrT19FnT8yGGDVRpTkXcGfkfT37HYLuWFYAgEjUSK1?cluster=devnet), [model](https://explorer.solana.com/address/CutfHeMxCDB9ytiA9XrVRBepzjTmH42HPXtrpWrQJs7S?cluster=devnet) |
| That a story is what the model writes, transaction by transaction, against a run on your own computer | `npm run llm:replay` for the test network's story, `npm run llm:replay -- --session FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx --cluster mainnet-beta` for mainnet's ([what it compares](llm/README.md#check-a-story)). Needs Rust and Node |
| Neuron Network's checkpoints on Solana's test network | [Solana explorer](https://explorer.solana.com/address/DSxchsKqUd297p7DN93BTeZapUX5Lkf8Ny4MjoW3nkVH?cluster=devnet) |
| The live story on Solana's test network, a page every hour | [Solana explorer](https://explorer.solana.com/address/43GJz3bw4J5xNxvgVmXAEJ3Wq7HKERnQf66RoysNV6k2?cluster=devnet) ([how to read it back](programs/neuron_record/README.md#on-devnet)) |
| Every line of the live story since 2026-12-05, with the question the model was asked and the transaction that asked it | [neuronnetwork.dev/feed/story](https://neuronnetwork.dev/feed/story) |
| Readers' questions and picks, each signed by the wallet that sent it | [/feed/ask](https://neuronnetwork.dev/feed/ask), [/feed/picks](https://neuronnetwork.dev/feed/picks) |
| The live chain's blocks and transactions from about the last half hour | [Explorer](https://neuronnetwork.dev/explorer/?network=live) |

## Take part

- **Put your character in the story.** On [the live story page](https://neuronnetwork.dev/terminal/#character), connect a Solana wallet, type a name and make three picks. The narrator brings your character in, it says a line, and one of the friends welcomes it. Your [profile](https://neuronnetwork.dev/profile) keeps the character.
- **Ask the cast a question.** On [the live story page](https://neuronnetwork.dev/terminal), pick Lily, Ben, Max or the narrator and write up to 100 characters. The character answers on its next turn.
- **Mark the good lines.** At [neuronnetwork.dev/picks](https://neuronnetwork.dev/picks) you get ten of the model's lines and mark each one good, not good or not sure.
- **Follow the build** on [X](https://x.com/NeuronNetworkAI).

Your wallet signs a character, a question or a set of picks as a message. That is free and moves no funds. What you send and the wallet address that signed it are public, and nothing is paid for them.

## Project status

Checked on 2026-12-14. **Live** means it is running where the row says. **Built** means the code and its tests are in this repo, and it isn't deployed or switched on. What comes next is on the [Roadmap](https://neuronnetwork.dev/roadmap).

### The model and the chain

| Piece | What it is | Status | Code |
|---|---|---|---|
| The model on Solana | stories260K, 260,000 parameters in one locked account | **Live on mainnet** since 2026-12-15, and on devnet | [llm/](llm/README.md), [neuron_llm](rollup/programs/neuron_llm) |
| Neuron Network | A rollup with one sequencer, built on Anza's `solana-svm`, with `sol_infer` calls for the model's math | **Live** on our servers since 2026-11-23 | [rollup/](rollup/README.md) |
| Agave 4.4 engine | The chain's engine moved from Agave 3.0.13 to 4.4.2. It keeps 3.0.13's runtime features, so blocks made on the old engine replay the same, and it also loads programs in sBPFv3, the format Solana takes now | Built. The live chain still runs 3.0.13 | [rollup/](rollup/README.md) |
| The live story | Lily, Ben, Max and a narrator, on SmolLM2-360M-Instruct | **Live** | [llm/terminal.cjs](llm/terminal.cjs), [deploy/terminal](deploy/terminal/README.md) |
| Checkpoints | A fingerprint of the chain (state root) posted to devnet every 150 blocks | **Live on devnet** | [neuron_settlement](programs/neuron_settlement/README.md), [rollup/node](rollup/node) |
| The story on Solana | The story's new lines, posted to devnet as a page every hour, in one unbroken line | **Live on devnet** since 2026-12-12 | [neuron_record](programs/neuron_record/README.md), [llm/pages.cjs](llm/pages.cjs) |
| A bigger model | SmolLM2-1.7B-Instruct, 1.7 billion parameters, on a chain created with room for big models | Built. Local chain only | [rollup/](rollup/README.md#big-models), [llm/](llm/README.md#a-model-in-the-billions) |
| Qwen3 | Qwen3-1.7B and Qwen3-4B-Instruct-2507 (1.7 and 4 billion parameters), on a chain created with room for big and wide models | Built. Local chain only | [rollup/](rollup/README.md#wide-models), [llm/](llm/README.md#qwen3) |
| Post-quantum keys | A second signature (ML-DSA-44) beside the usual one, checked by the chain | Built. Off on the live chain | [rollup/sequencer](rollup/sequencer), [llm/pq.cjs](llm/pq.cjs) |
| Bridge | Moves tokens between Solana and Neuron Network | Built. Local validator only | [neuron_bridge](programs/neuron_bridge/README.md), [sdk/src/bridge.ts](sdk/src/bridge.ts) |
| Model scorecard | Every model version measured the same way | Seven models scored | [llm/scorecard](llm/scorecard/README.md) |

### For readers

| Piece | What it is | Status | Code |
|---|---|---|---|
| The story's record | Every line of the story, in order, for anyone to read and copy | **Live** since 2026-12-05 | [llm/transcript.cjs](llm/transcript.cjs) |
| Reader questions | A reader asks a character a question, signed by their wallet | **Live** since 2026-12-04 | [llm/asks.cjs](llm/asks.cjs) |
| Reader picks | A reader marks ten of the model's lines, signed by their wallet | **Live** since 2026-12-06 | [llm/picks.cjs](llm/picks.cjs), [site/picks](site/picks) |
| Characters and profiles | A reader's own character visits the story for three turns. A profile shows what the wallet has done | **Live** since 2026-12-12. Sharing a visit is built, not live | [llm/guests.cjs](llm/guests.cjs), [llm/profiles.cjs](llm/profiles.cjs), [llm/card.cjs](llm/card.cjs) |
| Chapter openings | A new chapter begins with the narrator's last line of the one before | **Live** since 2026-12-06 | [llm/terminal.cjs](llm/terminal.cjs) |
| Your own terminal | A reader talks to the model in a conversation of their own, on the live story's chain (the site's `/cli/` page) | Built. Not deployed | [site/cli](site/cli), [llm/chats.cjs](llm/chats.cjs) |

### Other programs

| Piece | What it is | Status | Code |
|---|---|---|---|
| Allowance | A spending vault with an owner's rules for an AI assistant. It refuses an address made to look like one of the owner's payees | **Live on devnet** since 2026-12-07 | [neuron_allowance](programs/neuron_allowance/README.md) |
| Spend judge | A small model of our own that reads an assistant's payment request and answers approve, ask or block | On devnet, stored and locked. The allowance program there acts on its answer | [llm/judge](llm/judge/README.md) |
| The check | Rules an ordinary wallet saves about its own transactions, such as a weekly limit and who its contacts are. The money stays in the wallet | **Live on devnet** since 2026-12-08. No wallet app adds it yet | [neuron_check](programs/neuron_check/README.md), [sdk/src/check.ts](sdk/src/check.ts) |
| Receipts | A record of what an assistant did that can be proven later | Built. Local validator only | [neuron_receipts](programs/neuron_receipts/README.md) |

### Not yet

- Only the model on Solana is on Solana's main network, and nothing has had an outside audit. Its program can still be upgraded by our deployer key until it's locked after open testing.
- We run Neuron Network's only sequencer. Its blocks stay on our servers, so nobody outside can run the chain again and compare.
- A checkpoint is our claim. Nobody can challenge one, because fraud proofs aren't built.
- The chain doesn't check a reader's wallet signature. Our server does.
- The check only runs when the app that signs adds it. It doesn't stop someone who has the wallet's key.
- The 1.7-billion model can't move to the live chain. A chain gets room for big models when it is created.
- Post-quantum keys are off. The Solana side (checkpoints, program upgrades) uses Solana's ordinary keys.
- A character's name is checked against a list of words, and no list catches everything.
- Everything written to the chain is public, including readers' questions and the characters' answers. There is no private mode.
- GitHub doesn't run the push checks yet. Run them on your machine (see [Tests](#tests)).

## Build and run

You need:

- Rust 1.89.0 (pinned in `rust-toolchain.toml`)
- Solana CLI 3.0.x, and 4.3 or newer to deploy to devnet, testnet or mainnet ([why](programs/neuron_allowance/README.md#on-devnet))
- Anchor 0.32.1
- Node 22 or newer

```bash
npm ci
anchor build                      # the Solana programs
npm run rollup:build-programs     # the rollup's demo program
npm run llm:fetch                 # the small models, checked against pinned SHA-256 sums
npm run llm:build-programs        # neuron_llm, for Solana and for the rollup
```

```bash
npm run site                      # the site at http://localhost:4173
npm run rollup:node               # a local Neuron Network node, RPC at http://127.0.0.1:8999
npm run llm:live -- --prompt "Once upon a time"    # a story from a throwaway local node
npm run llm:replay                # the first story on Solana, read from devnet and run again here
npm run terminal -- --model smollm2-360m-instruct  # the characters, locally (see llm/README.md first)
```

After changing a program, `npm run sync-idl` refreshes the interface files in `sdk/idl` and `site/explorer/idl`. `anchor test` does that by itself.

## Repository layout

| Folder | What's in it |
|---|---|
| [llm/](llm/README.md) | The model: the whole-number math shared by the program and the tools (`core/`), the tool that converts and scores models (`cli/`), and the scripts that run the live story |
| [rollup/](rollup/README.md) | Neuron Network itself: the sequencer, the node (`neuron-node`), and the programs in its first block, including `neuron_llm` |
| [programs/](programs) | Anchor programs for Solana: [allowance](programs/neuron_allowance/README.md), [check](programs/neuron_check/README.md), [receipts](programs/neuron_receipts/README.md), [settlement](programs/neuron_settlement/README.md), [bridge](programs/neuron_bridge/README.md), [record](programs/neuron_record/README.md) |
| [sdk/](sdk/README.md) | TypeScript clients for those programs |
| [plugins/agent](plugins/agent/README.md) | Connects an assistant running on Neuron Agent to the allowance and receipts programs |
| [site/](site/README.md) | neuronnetwork.dev: static files, no build step |
| [deploy/](deploy/README.md) | The two services on Railway, `site` and `terminal` |
| [tests/](tests/README.md) | Tests for the Solana programs and the plugin, run on a local validator |
| [docs/](docs/README.md) | Planning notes from November 2026 and the brand board |
| [scripts/](scripts) | Small tools: the program reference for the docs and the tests table below |

## Tests

<!-- tests:start (written by scripts/test-table.cjs, don't edit by hand) -->
| Suite | Where | Tests | Run it with | In the push checks |
|---|---|---|---|---|
| Solana programs and the agent plugin, on a local validator | `tests/` | 124 | `anchor test` | No |
| Solana programs, unit tests | `programs/` | 48 | `cargo test` | No |
| The rollup's sequencer | `rollup/sequencer/` | 116 (7 only run when asked for) | `npm run rollup:test` | No |
| The rollup's node | `rollup/node/` | 80 (1 only run when asked for) | `npm run rollup:test` | No |
| The model's math | `llm/core/` | 37 | `npm run llm:test` | No |
| The terminal's driver | `llm/*.test.cjs` | 117 | `npm run terminal:test` | Yes |
| The story replay | `llm/replay.test.cjs` | 21 | `npm run llm:replay:test` | Yes |
| **All** | | **543** | | |
<!-- tests:end -->

Last full run of every suite: 2026-12-08, on one machine, all passed. The story replay's suite, four of the model's tests and seven of the terminal's were added on 2026-12-12 and passed that day. On 2026-12-15 the 16 tests of readers' own terminals (`llm/chats.test.cjs`), four of the sequencer's tests, two of the model's and three more of the terminal's were added, and all passed that day. The same day the rollup moved to Agave 4.4.2; two of the sequencer's tests were added with it, and the rollup's, the model's and the terminal's suites all passed on it. The counts come from the code (`npm run readme:tests`).

The rollup and model suites run the program files in `rollup/target/deploy`, not the source. Rebuild them first (`anchor build`, `npm run rollup:build-programs`, `npm run llm:build-programs`), or an old build fails tests the code would pass.

Checked by scripts of their own:

| What | Run it with |
|---|---|
| Post-quantum key formats, without a chain | `node llm/pq.test.cjs` (in the push checks) |
| Post-quantum keys against a real node | `node llm/pq.chain.test.cjs` |
| A whole story on a local node, compared with the same story on an ordinary computer | `node llm/story-check.cjs` |
| Real Solana clients (web3.js, spl-token, Anchor) against the node | `npm run rollup:smoke` |
| Checkpoints on a local validator | `npm run rollup:settlement-e2e` |
| A deposit and a withdrawal through the bridge, end to end | `npm run rollup:bridge-e2e` |

The push checks are the type check, the terminal's tests, the story replay's tests, the post-quantum format check and the tests table check ([checks.yml](.github/workflows/checks.yml)). They take a few seconds. The Rust and validator suites aren't in the workflow, so run the ones your change touches before merging.

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/louz514/neuron-network/issues). [CONTRIBUTING.md](CONTRIBUTING.md) covers branches, commit messages, what to run before a pull request and when to update the tables above.

Please report a security problem privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## License

The code in this repo is under the [Apache License 2.0](LICENSE). The models and files we didn't write keep their own licenses, listed in [NOTICE](NOTICE) and [LICENSES/](LICENSES). The license doesn't let anyone use the Neuron Network name or logo.
