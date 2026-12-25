# Packages

Code that apps, tests and other people's programs build on, one folder each. The services are in [apps/](../apps/README.md), and every package here is used from this repository.

| Folder | What's in it |
|---|---|
| [model/](model/README.md) | The language model: its whole-number math, its engine, and the tools and scripts that convert, score and check models. A Rust workspace of its own |
| [lane-client/](lane-client/README.md) | Asks the chain's models a question from an app's own wallet, on the test network |
| [model-client/](model-client/README.md) | Drives the language model's program, and starts a chain to run it on |
| [sdk/](sdk/README.md) | TypeScript clients for the Solana programs in [programs/](../programs) |
| [agent-plugin/](agent-plugin/README.md) | Connects an assistant running on Neuron Agent to the allowance and receipts programs |
