This is the part of the node that writes and checks the answers on Neuron Network's model lane. It runs a model on recorded conversations, to write the answers the next block holds and to check the answers other machines wrote, so that every answer a block holds is the model's own, to the byte.

It hides how an answer gets written: which card runs it, which model copies are loaded, which conversations are kept in memory, and whether an operator's machine did the work. The design behind it is in [docs/model-lane.md](../../../../../docs/model-lane.md) and [docs/outside-cards.md](../../../../../docs/outside-cards.md).

## Using it

```rust
let runner = Arc::new(Runner::new(&genesis, &data_dir, lane_config)?);
let lane = Lane::new(runner, rules, None);
lane.scan(&rollup);
lane.spawn();

let work = lane.take_work(slot);
lane.after_block(landed, |key| conversation_at(key));
```

`Runner` also works alone: `neuron-node write` uses it on an operator's machine, and replay hands it to `check_answers` to run recorded answers again. Those callers and the node share the door because they run the same answers on the same cards.

## What may surprise you

- A copy of a model runs on a place: a card, several cards that split one copy, or the processor.
- A model is read from disk by the first request that needs it and kept for the node's life. Only requests for the same model wait for that.
- A card that isn't there stops the node at the start. A card without room for a model is left out for that model only. A card that fails in a run hands its batch to another and isn't used again until a restart.
- A card that fails its check with one model is dropped for all of them, because a card that adds wrong can't be trusted with any. `copies()` no longer counts it. `neuron-node write` is what asks for this check. How a card is judged is in [packages/model/engine](../../../../../packages/model/engine/README.md#checking-each-card-on-its-own).
- One text the engine can't read stops a whole reading pass, so it is taken out and the rest are read again.
- A kept session always reads at least the last word again, because the classifier has to run on it. A turn that stopped at its limit picked its last word without running it through the layers, so the kept session ends one word short.
- A conversation's level (`Conversation::level`, 1 when none is stored) decides what is read again: a machine's answer: level 1 or none always, level 0 only when `SecondLook` draws it; the node's own cards' answer: level 1 always, level 0 or none by `SecondLook`. The draw takes the node's secret and a counter, and never anything in the request.
- A level 1 answer, from a machine or from this node's own card, can wait in `Offered` for another machine up to `check_wait_ms`, then in `Lent` for the time the machine has. When either runs out it falls back to this node's own cards (`Sent` for a machine's answer, `Written` for a card's). On a node with one card the card's own answer waits too, since there is no other card, and is read on that card afterwards as a last resort: `check` reads it on the writer only when no other card works, counts it in `CheckNumbers::on_writers_card` and not as a second check, and keeps the one card in use when it finds it wrong.
- A conversation `Operators::keeps` (an owner in `keep_owners`, such as the story's) is never open to a machine. One `Operators::lends_first` (any other, while a machine that hosts its model has asked lately) is held from this node's cards for `follow` from the first time they look at it. A request a machine once took isn't held again when it comes back, late, wrong or handed back. A follow-up whose last answer this node's cards wrote holds no machine off.
- An answer waiting to be read comes before any request waiting to be written, because it is nearer to a block.
- An unreadable answer fails its request instead of going back in the queue. Anything an operator could do to cause it is refused when the answer arrives, so the fault is in the request or in this node's cards.
- A machine waiting for work takes `asked()` before it looks with `hand_out`, so a request that arrives in between is seen.
- `close()` ends the calls held open for operators' machines, because a server waits for its open calls before it stops.
- A file that isn't a model is remembered by its size and time, so it is read again only once it changes.
- A stopping node waits for the lane's threads, for the last save of the operators' book. The wait has a limit, so a card that hangs can't hold the node.
- While requests wait, one log line a minute gives the queue's length, the longest wait and how many failed.
- Which keys were late or wrong with a request is kept in memory, and nowhere else. After a restart, such a key can get that request once more.
- The work fingerprint is described in [docs/model-lane.md](../../../../../docs/model-lane.md#work-fingerprint). Its numbers are hashed in little-endian order: the position and the word as `u32`, the slot as `u64`, and the last layer's output as `i32`.

## Tests

From `apps/chain/`. The first two need no model. The others need `packages/model/weights` ([packages/model/scripts/fetch.sh](../../../../../packages/model/scripts/fetch.sh)), and pass without testing anything when it is absent.

```bash
cargo test --release -p neuron-node --lib lane
cargo test --release -p neuron-node --test lane_queue
cargo test --release -p neuron-node --test lane
cargo test --release -p neuron-node --test outside
```

## Must not

- **Never make the block loop wait for an engine.** `take_work` takes what is ready and nothing else.
- **Never let the card change an answer.** The engine's sums are exact, so every place writes the same bytes. A conversation carried on from a kept session gives the same answer as a new one.
- **Never believe an operator's machine for a conversation of level 1, or none, and never believe two machines of the same key.** Its answer reaches a block only after a card other than its writer has read it again and found it the model's, to the byte: another operator's machine when one is there (it says only right or wrong; wrong sends the answer to this node's own cards to decide), else this node's own. A level 0 conversation's answer is read again only when the secret share picks it (`SecondLook`), and the key that sent an unread one isn't counted right for it.
- **Never offer a machine its own answer to read.** `Entry::offered_to` leaves out the key that wrote it, and a machine that is late with a check is skipped for that answer.
- **Never give a request to the same key twice** once that key was late or wrong with it, while the node runs. A request given back, or lost on the way, doesn't count against the key.
- **Never save the operators' book with the queue held.** `Operators::save` writes to disk. A thread that has saved looks at the queue again before it waits, and saves again if anything was counted meanwhile.
- **Never change the fingerprint.** It is recorded in blocks, and every checker computes it too.
