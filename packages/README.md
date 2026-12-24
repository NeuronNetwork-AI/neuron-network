# Packages

Code that apps, tests and other people's programs build on. Nothing here is a service of its own (those are in [apps/](../apps/README.md)), and nothing here is published to a registry yet.

Two of them are easy to mix up. An app that asks the chain's models a question uses [lane-client](lane-client/README.md). [model-client](model-client/README.md) is our own tool: it drives the language model's program step by step, and needs this whole repository.
