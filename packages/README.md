# Packages

Code that apps, tests and other people's programs build on, one folder each. Nothing here is a service of its own, and nothing here is published to a registry yet. What runs is in [apps/](../apps/README.md).

| Folder | What's in it |
|---|---|
| [model/](model/README.md) | The language model: its whole-number math, its engine, and the tools and scripts that convert, score and check models. A Rust workspace of its own |
| [lane-client/](lane-client/README.md) | Asks the chain's models a question from an app's own wallet (test network only) |
| [model-client/](model-client/README.md) | Drives the language model's program, and starts a chain to run it on |
| [sdk/](sdk/README.md) | TypeScript clients for the Solana programs in [programs/](../programs) |
| [agent-plugin/](agent-plugin/README.md) | Connects an assistant running on Neuron Agent to the allowance and receipts programs |
