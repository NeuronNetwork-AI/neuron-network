# Models

Lists the models the chain offers, and lets the key that adds models announce one and send its file.

The page readers see is [apps/site/models](../../site/models). How to add a model is in the [deploy guide](../deploy/README.md).

## What may surprise you

- The public's window on the chain only looks things up. This is the one exception, so that the key that adds models never has to be on the server.
- The key pays for its notices itself: a fee of 5,000 lamports and 0.0018 SOL of rent each. The story's payer gives it 1 SOL when it holds under 0.1, once at each start.
- The numbers of a notice are those of the lane program, in `apps/chain/sequencer/src/lane.rs`, and the size of a piece is `MAX_PIECE` in `apps/chain/node/src/upload.rs`. Change them together.
- A piece of a file is up to 8 MB and is passed on while it arrives, so none is held in memory. That is why the upload leaves the body unread, unlike other routes.
- The list has every model live on the chain, the team's list or not. `TERMINAL_CHAT_MODELS` only gives a model a nicer name and line, and the Terminal offers only the models on it (`chat`). Any other is named from its address, with no line.
- A model's size is the length the chain has for it. Only a model placed at genesis, which has none there, is measured from the server's copy of its file.
- A model nobody hosts has 0 machines. `null` means that the node couldn't count them.
- An upload's address must name the model without percent codes. [Operators](../operators/README.md) answers every other address under `/sync/`.

## Must not

- Pass a transaction on unless it is a notice, signed alone by the key the lane's rules name.
- Decide whether a piece of a file is right. The node checks its signature.
