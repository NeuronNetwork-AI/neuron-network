This is the part of the node that writes and checks the answers on Neuron Network's model lane. It runs a model on recorded conversations, to write the answers the next block holds and to check the answers other machines wrote, so that every answer a block holds is the model's own, to the byte.

It hides which card runs an answer, which models are loaded, which conversations are kept in memory, and whether an operator's machine did the work. The design is in [docs/model-lane.md](../../../../../docs/model-lane.md) and [docs/outside-cards.md](../../../../../docs/outside-cards.md), and what each level of checking promises is in the [chain's README](../../../README.md#levels-how-many-times-an-apps-answers-are-checked).

`Lane` is the node's queue, and `Runner` runs the models. `Runner` also works alone, for `neuron-node write` and for replay (`check_answers`).

## Must not

- **Never make the block loop wait for an engine.** `take_work` takes what is ready and nothing else.
- **Never let the card change an answer.** The engine's sums are exact, so every place writes the same bytes, and a conversation carried on from a kept session gives the same answer as a new one.
- **Never believe an operator's machine for a conversation of level 1, or of none, and never let a machine read again what its own owner's machines wrote.** An owner is the wallet a machine is linked to, or the machine itself when it has none. An answer goes to another make of card first, when a proven machine has one. A card other than the writer has to find the answer the model's, to the byte. If a machine says "wrong", this node's own card decides, or, for a model this node doesn't run, another machine writes it again.
- **Never count a level 0 answer as right for its key** when nobody read it again.
- **Never let a machine see which level 0 answers are read again.** The draw takes the node's secret and a counter, and nothing in the request.
- **Never offer a machine its own answer to read,** and never give a request to a key again once it was late or wrong with it.
- **Never save the operators' book with the queue held,** because `Operators::save` writes to disk. A thread that has saved looks at the queue again before it waits.
- **Never change the fingerprint.** It is recorded in blocks, and every checker computes it too. Its numbers are hashed in little-endian order: the position and the word as `u32`, the slot as `u64`, and the last layer's output as `i32` ([what it covers](../../../../../docs/model-lane.md#work-fingerprint)).

## What may surprise you

- A card that fails its check with one model is dropped for all of them, because a card that adds wrong can't be trusted with any. `neuron-node write` is what asks for this check.
- One text the engine can't read stops a whole reading pass, so it is taken out and the rest are read again.
- A kept session always reads at least the last word again, because the classifier has to run on it. A turn that stopped at its limit picked its last word without running it through the layers, so the kept session ends one word short.
- On a node with one card, a level 1 answer that no machine reads in time is read again by the card that wrote it. That doesn't count as a second check, and the one card stays in use even when the answer was wrong.
- A model this node doesn't run (`[lane] models`) is never written or read on its own cards. Its level 1 answers are offered to other owners' machines again and again until one reads them or the request expires, and a doubted one is written again by another machine without counting anyone wrong, since no card here can say who was.
- An answer waiting to be read comes before any request waiting to be written, because it is nearer to a block.
- A machine's answer that this node can't read fails its request instead of going back in the queue. What an operator could do to cause that is refused when the answer arrives, so the fault is in the request or in this node's cards. When it was this node's own card that wrote the answer, the answer is used as it is, and the log says so.
- A machine waiting for work takes `asked()` before it looks with `hand_out`, so a request that arrives in between is seen.
- `close()` ends the calls held open for operators' machines, because a server waits for its open calls before it stops. A stopping node then waits a bounded time for the lane's threads, so a card that hangs can't hold it.
- Which keys were late or wrong with a request is kept in memory, and nowhere else. After a restart such a key can get that request once more.

## Tests

From `apps/chain`. The last two need the small models (`npm run model:fetch`), and pass without testing anything when those are absent.

```bash
cargo test --release -p neuron-node --lib lane
cargo test --release -p neuron-node --test lane_queue
cargo test --release -p neuron-node --test lane
cargo test --release -p neuron-node --test outside
```
