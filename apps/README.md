# Apps

What runs or ships on its own, one folder each. Code that apps, tests and other people's programs build on is in [packages/](../packages/README.md).

| Folder | What's in it |
|---|---|
| [site/](site/README.md) | neuronnetwork.dev: static files, no build step. Everything in it but `deploy/` is published |
| [web/](web/README.md) | The same site moving to React, one page at a time. Not live |
| [terminal/](terminal/README.md) | The server behind the live site, one folder for each feature |
| [chain/](chain/README.md) | Neuron Network itself: the sequencer, the node (`neuron-node`) and the programs in its first block. A Rust workspace of its own |
| [checkup/](checkup/README.md) | The wallet check-up's server. Its page is in `site/checkup/` |

An app's deploy files are in its own `deploy/` folder. The three Dockerfiles Railway builds are still in [deploy/](../deploy/README.md), which says why.
