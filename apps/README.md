# Apps

What runs or ships on its own, one folder each. Code that apps, tests and other people's programs build on is in [packages/](../packages/README.md).

| Folder | What's in it |
|---|---|
| [site/](site/README.md) | neuronnetwork.dev: static files, no build step. Everything in it is published |
| [terminal/](terminal/README.md) | The server behind the live site, one folder for each feature |
| [chain/](chain/README.md) | Neuron Network itself: the sequencer, the node (`neuron-node`) and the programs in its first block. A Rust workspace of its own |
| [checkup/](checkup/README.md) | The wallet check-up's server. Its page is in `site/checkup/` |

How each one is built and run on Railway is in [deploy/](../deploy/README.md).
