The model lane writes a model's answers to the questions waiting on this node's chain, ready for the next block.

It hides how an answer gets written: which card runs it, which model copies are loaded, which conversations are kept in memory, and whether an operator's machine did the work. The design behind it is in [docs/model-lane.md](../../../../docs/model-lane.md) and [docs/outside-cards.md](../../../../docs/outside-cards.md).

## Using it

```rust
let runner = Arc::new(Runner::new(&genesis, &data_dir, lane_config)?);
let lane = Lane::new(runner, rules, None);
lane.scan(&rollup);
lane.spawn();

let work = lane.take_work(slot);
lane.after_block(landed, |key| conversation_at(key));
```

`Runner` also works alone: `neuron-node write` uses it on an operator's machine, and replay hands it to `check_answers` to run recorded answers again.

## Words

- **Place**: where one copy of a model runs. It is a card, several cards that split one copy, or the processor.
- **Copy**: a model loaded on one place. Every model gets a copy on every place that has room for it.
- **Request**: a conversation and the slot of the Ask it waits on.
- **Read again**: one pass over a finished answer to see if it is what the model writes.

## Must not

- **Never make the block loop wait for an engine.** `take_work` only takes what is ready.
- **Never let the card change an answer.** The engine's sums are exact, so every place writes the same bytes. A conversation carried on from a kept session gives the same answer as a new one.
- **Never believe an operator's machine.** Its answer reaches a block only after one of this node's own cards has read it again and found it the model's, to the byte.
- **Never give a request to the same key twice** once that key was late or wrong with it. A request given back, or lost on the way, doesn't count against the key.
- **Never save the operators' book with the queue held.** `Operators::save` writes to disk. A thread that has saved looks at the queue again before it waits, because a request may have come in meanwhile.
- **Never change the fingerprint.** It is recorded in blocks, and every checker computes it too.

## The work fingerprint

It starts as `sha256("neuron-lane-work-v1" ‖ conversation ‖ request_slot LE)`. Every pick of the classifier, in order, takes it to `sha256(h ‖ position u32 LE ‖ token u32 LE ‖ residual)`. The residual is the last layer's output at that position, `dim` i32 LE. The picks are the words written, then the one that ended the turn, if one did.

The steps of recent answers are kept, so a checker whose run disagrees can find the first position where the two differ.

## What isn't obvious

- A model is read from disk by the first request that needs it and kept for the node's life. Only requests for the same model wait for that.
- A card that isn't there stops the node at the start. A card without room for a model is left out for that model only. A card that fails in a run hands its batch to another and isn't used again until a restart.
- One text the engine can't read stops a whole reading pass, so it is taken out and the rest are read again.
- A kept session always reads at least the last word again, because the classifier has to run on it. A turn that stopped at its limit picked its last word without running it through the layers, so that word isn't in the kept session yet.
- An answer waiting to be read comes before any request waiting to be written, because it is nearer to a block.
- An unreadable answer fails its request instead of going back in the queue. Anything an operator could do to cause it is refused when the answer arrives, so the fault is in the request or in this node's cards.
- A machine waiting for work takes `asked()` before it looks with `hand_out`, so a request that arrives in between isn't missed.
- `close()` ends the calls held open for operators' machines, because a server waits for its open calls before it stops.

## Tests

From `rollup/`. The first two need no model. The others need `llm/weights` ([llm/fetch.sh](../../../../llm/fetch.sh)).

```bash
cargo test --release -p neuron-node --lib lane
cargo test --release -p neuron-node --test lane_queue
cargo test --release -p neuron-node --test lane
cargo test --release -p neuron-node --test outside
```
