# docs

The brand board, the pictures in the root README, the model lane's designs, and the planning notes from November 2026.

For what is built and running today, read the [root README](../README.md), which has the [architecture](../README.md#architecture). The docs written for people outside are on the site, from [`apps/site/docs`](../apps/site/docs).

| Where | What's in it |
|---|---|
| [model-lane.md](model-lane.md) | Written 2026-12-15: the model lane, a second lane on Neuron Network where a node writes whole replies on a GPU, and its milestones |
| [checking-answers.md](checking-answers.md) | Written 2026-12-17: how answers on the model lane can be checked without the hardware that wrote them, and which steps of that are built |
| [outside-cards.md](outside-cards.md) | Written 2026-12-18: how graphics cards in other machines, our own rigs and then other people's, can write answers for the model lane, and how each answer is checked before its block. A design. Step 1 is built: another machine writes for a node, also through the story's driver, on one laptop |
| [testing.md](testing.md) | How the tests work: how a known bug is marked, what skips on a machine with nothing built, and what the longer tests rely on |
| [brand/](brand/README.md) | The brand board and the design rules every page follows |
| [readme/](readme) | The pictures in the root README: our banner (made from [the brand background](brand/neuron-background-3000x1000.png)), the live story, taken 2026-12-14, and the architecture diagram, drawn from [architecture.html](readme/architecture.html) by `node docs/readme/render.mjs`. Also the repo's social preview ([social-preview.png](readme/social-preview.png), 1280 × 640), which GitHub only takes as an upload in the repo's settings |
| [planning/](planning) | The numbered notes below |

## Planning notes

Written 2026-11-20 to 2026-11-22. They describe the plan as it stood then, with the assistant product in front. Where they differ from the code or the [Roadmap](https://neuronnetwork.dev/docs/roadmap/), the code and the Roadmap are current.

| File | What's in it |
|---|---|
| [01-vision.md](planning/01-vision.md) | Product concept, how it makes money, why it wins |
| [02-architecture.md](planning/02-architecture.md) | The layer stack as first planned, what was to live on and off chain, a diagram. The architecture as built is in the [root README](../README.md#architecture) |
| [03-llm-on-solana.md](planning/03-llm-on-solana.md) | How to run a language model on Solana (three tiers), small models reviewed, determinism |
| [04-agent-runtime.md](planning/04-agent-runtime.md) | The agent runtime, Neuron Agent (from OpenHermit): its stack and the integration plan |
| [05-user-flow.md](planning/05-user-flow.md) | A top-down checklist for people new to this, and a translation sheet |
| [06-apps-and-work-agents.md](planning/06-apps-and-work-agents.md) | App categories, and a closer look at work agents |
| [07-roadmap.md](planning/07-roadmap.md) | Year-one phases and quarterly milestones |
| [08-naming.md](planning/08-naming.md) | The name decision, conflicts found, tagline options |
| [09-research-and-sources.md](planning/09-research-and-sources.md) | Projects reviewed, papers, links |
| [10-open-questions.md](planning/10-open-questions.md) | Decisions still open, and next steps |
