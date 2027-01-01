# docs

The brand board, the root README's pictures, the model lane's designs, and the planning notes from November 2026.

For what is built and running today, read the [root README](../README.md), which has the [architecture](../README.md#architecture). The docs written for people outside are on the site, from [`apps/site/docs`](../apps/site/docs).

- **Designs.** [model-lane.md](model-lane.md), [checking-answers.md](checking-answers.md) and [outside-cards.md](outside-cards.md) are designs. Each says at the top when it was written and which parts were built by then.
- **Planning notes.** The numbered notes in [planning/](planning) are from 2026-11-20 to 2026-11-22 and describe the plan as it stood then. Where they differ from the code or the [Roadmap](https://neuronnetwork.dev/docs/roadmap/), the code and the Roadmap are current.
- **The model file** that the chain and the engine read, and which rules take which file, is in [model-file.md](model-file.md).
- **How the tests work** is in [testing.md](testing.md), and the design rules every page follows are in [brand/](brand/README.md).

## The pictures

- The architecture diagram is drawn from [architecture.html](readme/architecture.html). Change that file, then run `node docs/readme/render.mts`.
- GitHub takes the repo's social preview ([social-preview.png](readme/social-preview.png)) only as an upload in the repo's settings, so changing the file here changes nothing there.
