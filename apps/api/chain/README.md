# Chain

Starts the chain the story is written on, sets up its keys, and stops it.

A restart replaces everything in `chain.now`, so ask for it each time and don't keep it.

## Keys

- **A lost story key:** if the file of the story's post-quantum key is gone or holds another key, the start stops. Put the file back or start a new chain, because nothing can stand in for it. No new file is made, so the loss isn't covered up.
- **A lost voice key:** the voice gets a new pair, and the old files are kept with `.lost-` and the time in their names. A voice only co-signs its turns, and owns nothing.
- The order matters: the node, the story's key, the key that pays for Steps, the voices, then the readers' key. Once the story's key requires its post-quantum key, it can't even give SOL without it.
- A key file is on disk before anything is registered with it. A key that the chain requires and no file holds can't be replaced.
- The key that pays for Steps controls nothing, so it has no post-quantum key.
- Readers' chats have their own key on the lane, so the node can keep the story on its own cards.
- A sequencer's key given as text is written to a file when the chain starts, because the node reads it from there.

## What may surprise you

- The lane's rules are set for good when the lane starts. A setting that differs later is told and does nothing.
- If the key that adds models can't be given SOL, the story goes on. The next start tries again.
- A stop waits up to 25 seconds, because the node saves a snapshot as it ends. The host ends the server soon after.

## Must not

- Say what a key file holds.
- Know the story, its turns or its feed.
