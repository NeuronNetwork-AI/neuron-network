# Packages

Code that apps, tests and other people's programs build on. The services are in [apps/](../apps/README.md), and every package here is used from this repository, except [private-question](private-question/README.md), which waits for the sealed machines it locks questions for. The program those machines run is with the model, in [model/private-machine](model/private-machine/README.md).

Two of them are easy to mix up. An app that asks the chain's models a question uses [lane-client](lane-client/README.md). [model-client](model-client/README.md) is our own tool: it drives the language model's program step by step, and needs this whole repository.
