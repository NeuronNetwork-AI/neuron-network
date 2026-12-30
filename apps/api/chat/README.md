# Chat

Holds a reader's own conversation with a model. Each message and each reply is written on the chain, where anyone can read it.

The page readers see is [apps/site/terminal](../../site/terminal). How to switch it on is in the [deploy guide](../deploy/README.md#readers-own-terminals).

## What may surprise you

- An id is the only key to a conversation: whoever has it may continue it, because a reader's address on the network can change. Reading one needs no pass, because its words are on the chain.
- Conversations live in memory, so a restart ends them. The addresses of the sessions on the chain are kept in a file, and used again.
- Conversations share a few sessions, because each one holds a large deposit. A conversation that lost its session, or filled it, starts over from the system message and as many of its latest turns as fit.
- The system message is the model family's own, and a request to keep answers short. Without the first, a small model made up products of ours. Without the second, it wrote long lists. It says nothing about Neuron Network, because a small model repeats such facts back wrong.
- A model added to the lane is read in the background, because 4 GB takes a while and the story goes on meanwhile. Its tokenizer has to give a line back unchanged, which shows that it is this model's.

## Must not

- Send a message to a gated model without a pass that the [wallet gate](../wallet-gate/README.md) takes. Every message needs it.
- Load the wallet gate, the story or anything from `packages/model-client/`. What it needs is passed in.
- Log a reader's words.
