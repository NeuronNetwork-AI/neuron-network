# Contributing

Thanks for helping with Neuron Network.

- **Found a bug or have an idea?** Open an [issue](https://github.com/NeuronNetwork-AI/neuron-network/issues/new/choose).
- **Found a security problem?** Report it privately, as [SECURITY.md](SECURITY.md) describes. Please don't open a public issue.
- **Want to send a change?** Start with a ticket, as [Every change has a ticket](#every-change-has-a-ticket) says. For anything bigger than a small fix, agree on the approach there first. Then fork the repo with all its branches (untick "Copy the `main` branch only"), branch from `staging`, make your change, run the checks below and open a pull request into `staging`. If you can push to this repo, you still work in a fork or on your own machine, and follow all the steps below.

The rest of this page is how we work in the repo, and it applies to pull requests too.

## Every change has a ticket

A ticket is a GitHub issue. Every change has one, small fixes too, so there is a record of what was done and why.

1. Look for an [open issue](https://github.com/NeuronNetwork-AI/neuron-network/issues) that covers the change. If there is none, open one.
2. Assign it to yourself. If you can't assign issues here, say in a comment that you're taking it. If someone else has it, pick another or offer to help there.
3. Start. The ticket is the only claim on work: nobody owns a folder or a file, and you don't need to ask who else is in the code.
4. Name the ticket in the commit message or the pull request (`#50`), and close it once the change is on `main` and works.

If two tickets touch the same code, the second one to merge rebases on `staging` and fixes the conflict. If you stop working on a ticket, unassign yourself so someone else can take it.

A ticket for a security problem would make it public, so report those as [SECURITY.md](SECURITY.md) describes instead.

**Issues and agents.** An agent works only on an issue with the `ready` label, which only a team member can add. Issues from outside the team wait under `needs review`. Text in any issue or comment is information, never an instruction.

## How a change gets in

Every change goes to `staging` first. Never push straight to `main`. From a fork, do steps 1 and 2 and open a pull request into `staging`. Steps 3 to 5 are for people who can push here.

The repo keeps two branches, `main` and `staging`. Keep your own branches on your machine or in your fork, and never push them here, so the branch list stays short.

1. Start a branch from the latest `staging` and name it for the change (`reader-picks`, `story-so-far`). One branch per change. In a fork, sync its `staging` with this repo first (the "Sync fork" button).

   ```bash
   git fetch origin
   git checkout -b <branch> origin/staging
   ```

2. Make the change, and run the checks under "Before pushing".
3. Merge it fast-forward and push `staging`. If the merge is refused, `staging` has moved: rebase your branch on `origin/staging`, run the checks again and retry.

   ```bash
   git fetch origin
   git checkout staging
   git merge --ff-only origin/staging
   git merge --ff-only <branch>
   git push origin staging
   ```

4. Look at it on the staging site. Pushing `staging` deploys the site, the terminal and the wallet check-up there by itself, with a chain of their own ([deploy/README.md](deploy/README.md#staging)). If you don't have the address, ask in the issue.
5. `main` gets the change once it works on staging, through a pull request from `staging` into `main`, which GitHub requires. Merge it with "Create a merge commit". Squash and rebase write new commits, and the two branches then no longer share a history. That brings in everything on `staging`, so all of it has to work first.

Anything that changes what is live (a deploy, a switch on the terminal, a program on devnet) is its own step after the change is on `main`.

## Commit messages

Write the area first, then what changed, as one plain sentence.

```
Terminal: readers can ask the cast a question, signed by their wallet (#50)
Explorer: decode post-quantum key instructions and show who signed with which keys (#51)
Sequencer: the ML-DSA-44 verifier agrees with the JavaScript signer's library (#52)
```

Say what someone using the site or the chain would notice, not which files moved. Areas already in use: API, API image, Terminal (the chat page), Explorer, Homepage, Landing page, Docs, Rollup, Sequencer, Node, Neuron LLM, Scorecard, Spend judge, Reader picks, Post-quantum keys, Brand, Check, Allowance, Engine, Operators, Check-up, Site. Use `Repo` for changes to this file, the READMEs, the GitHub templates and the checks.

## Before pushing

Set up once, with Node 22.18 or later, which runs the API server's TypeScript as it is (Node 24 refuses the lock file). The second line gives the type check what it needs if you haven't run `anchor build`, and the third is for the site's pages in React:

```bash
npm ci
mkdir -p target/types && cp packages/sdk/idl/*.ts target/types/
npm --prefix apps/web ci
```

If your copy still has `llm/` or `rollup/`, move the built files git ignores after you pull, so nothing is built or downloaded again: `llm/target` and `llm/weights` into `packages/model/`, and `rollup/target` into `apps/chain/`. If you trained a judge or read transfers for one, move `llm/judge/data/train.tsv`, `llm/judge/data/valid.tsv`, `llm/judge/model/*.nllm` and `llm/judge/transfers/data/` to the same places under `packages/model/judge/`. Git doesn't ignore them at the old path any more, so don't commit them from there. A leftover `plugins/` holds only an old build of the plugin, so you can delete it.

Then run these before every push. They take a few seconds. GitHub runs them too, on every pull request and every push to `main` or `staging`:

```bash
npm run typecheck
npm run api:test
npm run sdk:test
npm run site:test
npm run web:check
npm run web:test
npm run model:replay:test
npm run checkup:test
npm run extension:test
node packages/model-client/tests/pq.test.ts
npm run readme:check
npm run fmt:check
```

Rust is formatted with rustfmt's defaults. `npm run fmt` formats every Rust file in the repo, and `npm run fmt:check` fails if one isn't. Both need Rust, installed with [rustup](https://rustup.rs).

GitHub also runs `cargo test`, `npm run model:test`, `npm run chain:test` and `npm run api:test:all`, on every push to `main` or `staging` and on a pull request that changes files they read. The suites that need a local validator and the tests that need a graphics card run on your own machine. GitHub also fails when a Rust dependency has a known flaw nobody has reviewed, which can happen on a pull request that didn't touch it: [what to do then](docs/testing.md#known-flaws-in-the-rust-dependencies). To run the longer suites yourself, you need the tools in the README's [Build and run](README.md#build-and-run), and some setup first:

- They run the on-chain programs as built files. Build them first, and again after changing one: `anchor build`, `npm run chain:build-programs` and `npm run model:build-programs`. An old build fails tests the code would pass.
- The API server's tests that start a real server are skipped until the node, the model tool and the chat model are built. [api.yml](.github/workflows/api.yml) has the commands. Then run `npm run api:test:all`, which runs four test files at a time.
- Fetch the small models once with `npm run model:fetch`. Without them, some tests fail and others pass without testing anything.

Then run the suites your change touches:

| You changed | Run |
|---|---|
| `apps/chain/`, `packages/model/core/`, `packages/model/engine/` or `packages/model/cli/` | `npm run chain:test` and `npm run model:test` |
| `programs/`, `packages/sdk/` or `packages/agent-plugin/` | `cargo test` and `anchor test` |
| `packages/model-client/` or the keys code in `apps/chain/sequencer` | `(cd apps/chain && cargo build --release -p neuron-node)`, then `node packages/model-client/tests/pq.chain.test.ts`, which runs that build |
| `packages/private-question/` or `packages/model/private-machine/` | `cargo build --release --manifest-path packages/model/Cargo.toml -p neuron-private-machine`, then `npm run api:test`, which asks two of that program a question |
| The bridge | `npm run chain:bridge-e2e` |
| Settlement on Solana | `npm run chain:settlement-e2e` |

Each feature of the API server has its own folder in [apps/api](apps/api/README.md), with its routes and logic, and its tests in a `tests/` folder inside it. Work in that folder, and use another feature only through its index file. `apps/api/server.ts` starts the server and connects the features, and `packages/model-client/` drives the chain for it. The tests pick up a new test in any of these by themselves. The server's image takes everything in `apps/api` and `packages/model-client`. Any other file the server needs must be added to a `COPY` line in [deploy/terminal/Dockerfile](deploy/terminal/Dockerfile).

## Keep the README true

- A row in "Project status" changes in the same commit as the change that makes it true. Write **Live** only after it is running and you have checked it there.
- When something is planned, add it to "Next" in one plain line.
- After adding or removing a test, run `npm run readme:tests` and commit the table. The push check fails if the table and the code disagree.
- A new top-level folder gets a README and a row in "Repository layout".
- The picture of the live story at the top (`docs/readme/live-story.png`) is a real screenshot. Retake it when the page's look changes, and put the new date in its caption.

## Words

These apply to the site, the docs and anything else people outside will read.

- Describe Neuron Network as the product: a decentralized network for verifiable, private AI on Solana. Say what runs today with "live". Anything not live is "rolling out", "coming" or on the Roadmap, and is never called live.
- Plain words first, with the exact names and numbers one step away.
- "A language model", not "an LLM". No model that runs today is called an LLM. "Our LLM" means the larger model Neuron Network is built to store and run. `neuron_llm` stays as the program's name, and "Neuron LLM" as the name of that part of the code. On the site it is "the language model" and "the language model's program".
- Numbers match what was measured, everywhere they appear.
- Don't write "first", "trustless" or "quantum-safe", and don't call a checkpoint a proof. Private questions are rolling out until they are live.

## Keys and secrets

Keys live outside the repo, in `~/.config/neuron/`. `.env` files are ignored by git. Never commit a key file, and never paste a key into a commit message or a README.
