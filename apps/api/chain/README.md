# Chain

Starts the chain the story is written on, sets up its keys, and stops it.

## Use it

```ts
const chain = await openChain({ settings: settings.chain, model: readModel(settings.model), voices, hasReaders });
chain.now.llm;          // writes under the story's key
await chain.restart();  // the same settings and keys, and a new `now`
await chain.stopped();  // waits for the node
```

`chain.now` holds the node, the model, the keys and the two writers of this run. A restart replaces all of it, so ask for it each time and don't keep it.

| File | What it does |
|---|---|
| `index.ts` | The door |
| `ports.ts` | What it needs of the program that starts a node, so a test can stand in for it |
| `running.ts` | Starts, restarts and stops the chain, in the order below |
| `model.ts` | Reads the story's model, or says how to get it |
| `node-options.ts` | What the node is started with |
| `post-quantum-keys.ts` | The story's key, the key that pays for Steps, and the voices' keys |
| `readers-key.ts` | The key readers' chats are written under |
| `lane-rules.ts` | Says what the lane's rules are, and gives SOL to the key that adds models |
| `key-files.ts` | The folder of keys, and a pair in a file |

## The order of a start

1. The node starts, with the model already in the chain's first block and locked. A kept chain carries on.
2. The post-quantum keys are set up: the story's key, the key that pays for Steps, then each voice.
3. The readers' key is set up, on the lane and where readers may chat.
4. The lane's rules are read and told, and the key that adds models gets SOL if it is low.

## Why it is so

- On the lane a turn waits on one transaction, so its landing is looked for every 25 ms.
- The story's key owns the story's session. Once it has a post-quantum key it requires it, so a forged Ed25519 signature can do nothing to the story.
- Each voice has a pair of its own and co-signs the turns it speaks. It owns nothing.
- A key that controls nothing pays for Steps. A turn is hundreds of them, anyone may run one, and the answer is the same whoever does, so they carry no 2.4 KB signature.
- The story's key is set up before the key that pays for Steps. Once it requires its post-quantum key, as on a kept chain, it can't even give SOL without signing with it.
- If the file of the story's post-quantum key is gone or holds another key, the start stops. Nothing here can stand in for it. This is looked at before any file is made, so a lost key isn't covered up by a new one that the chain has never seen.
- A voice whose file no longer holds its registered key gets a new pair, and the old files are kept with `.lost-` and the time in their names.
- A chain that has just taken post-quantum keys on has them from its next block, so the start waits for that block.
- A key file is whole and on disk before anything is registered with it. A key that the chain requires and no file holds can't be replaced.
- Readers' chats have a key of their own on the lane, so the node can tell them apart. The story stays on this node's cards, and readers' chats go to a machine that lends itself for their model.
- The lane's rules were set when the lane started. A wish that differs from them is told and does nothing.
- A key that adds models and couldn't be given SOL doesn't stop the story. It is tried again at the next start.
- A stop waits 25 seconds, because the node saves a snapshot of the chain as it ends. The host ends the server soon after that.
- Checkpoints are signed with the sequencer's key, which the node reads from a file. A key given as text is written to one when the chain starts.

## Must not

- Say what a key file holds.
- Know the story, its turns or its feed.
- Read the environment.

Run its tests with `node --test 'apps/api/chain/tests/*.test.ts'`. The whole start is also run by `apps/api/tests/start-up.test.ts`.
