# Story

Runs the live story: the cast takes turns on the chain, answers readers' questions, and every line is kept and posted to Solana.

The cast is [cast.json](cast.json). The page readers see is [apps/site/story](../../site/story), and how to switch each part on is in the [deploy guide](../deploy/README.md).

## What may surprise you

- A turn is saved as soon as its line is told, before the chain is asked anything more. So a crash goes on with the next turn. Only a kill between the line and its save can tell a turn twice.
- An answer that copies its question or a recent line is drawn again, up to three draws in all. A small model that sees itself copying copies more.
- Words the line doesn't use are taken back from the model's session, so the model reads only what viewers saw.
- On Solana, a page says where the last one ended, and the program refuses one that doesn't follow. After a send that went wrong, the record on Solana says where to go on.
- Pages are sent without a websocket. A node's websocket can go quiet, and the wait has to end.
- The live feed opens for every method, but the contract names only `GET`.

## Must not

- Load anything from `packages/model-client/`. The chain, the tokenizer and the session class are passed in.
- Put a line on the feed that the model didn't write.
- Change or remove an entry of a log. The record and the questions only grow.
- Let Solana, a log or a saved file that goes wrong stop the story.
