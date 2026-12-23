# API server

The server behind the live site, one folder for each feature. A ticket about one feature changes that feature's folder.

[server.ts](server.ts) starts the server. It reads the settings, starts the chain, opens the story and the other features, and hands them all to the web server. It holds no rule of its own. In the server's image, `server.cjs` is a link to it, for a start command that names it.

## How the server starts and stops

1. The settings are read and checked.
2. The saved story is read, and the feed goes on from it.
3. The story's model is read, then its tokenizer. The chain starts, with its keys.
4. The story opens, then picks, readers' profiles and operators' reports. The story is given the first two and carries on.
5. Readers' own terminals open, with the wallet gate and lending.
6. The web server listens, and the story's turns begin.

A stop (`SIGTERM`) ends the turn being written, tells every open stream about the pause, saves the story, and waits for the chain. It is listened for before the node starts, so it runs before the node's own. A turn that fails while the server stops waits for the exit, and starts nothing again.

A start that fails says why and ends with code 1. Picks and operators' reports are the exception: if their log can't be opened, the server says so and starts without them.

Without a kept chain, a new chain can come while the server runs. Picks, profiles and reports then all move to it.

| Folder | What's in it |
|---|---|
| [wallet-gate/](wallet-gate/README.md) | Which wallets may use the gated models and tools |
| [chat/](chat/README.md) | A reader's own conversation with a model |
| [explorer/](explorer/README.md) | The read-only window on the chain |
| [models/](models/README.md) | Which models the chain offers, and how one is added |
| [operators/](operators/README.md) | People who check the chain or lend a graphics card |
| [picks/](picks/README.md) | Readers' signed picks on the story's lines |
| [profile/](profile/README.md) | A reader's profile, their character in the story, and the picture of its visit |
| [story/](story/README.md) | The live story: its turns, readers' questions, its feed, and its pages on Solana |
| [settings/](settings/README.md) | What the server was told when it was started: its options and variables, read once and checked |
| [chain/](chain/README.md) | Starts the chain the story is written on, sets up its keys, and stops it |
| [contract/](contract/README.md) | The routes that have a schema, and the OpenAPI document made from them |
| [web/](web/README.md) | Answers every request, by connecting the features' routes to one server |
| [http/](http/README.md) | Reading a request, answering it, and how much each viewer may ask |
| [signatures/](signatures/README.md) | Whether a wallet signed a message |
| [moderation/](moderation/README.md) | What text people may write |
| [append-log/](append-log/README.md) | A log that can only grow, where each entry names the one before |
| [tests/](tests/README.md) | Starts the whole server, or checks how its features are connected |
| [scripts/](scripts/README.md) | Copies and checks what the live server keeps |
| [deploy/](deploy/README.md) | How the live server is built, started and set up. Its Dockerfile is still in [the root's deploy/](../../deploy/README.md) |

## Add or change a feature

1. Work in the feature's folder. Its page is in `apps/site/`, under the same name.
2. Let others use it only through its index file, `index.ts`. `tests/doors.test.ts` fails when a file reaches further in, `server.ts` included.
3. Before you move code here, pin what it does now: a test for each route through its index file, with its cost and its answer when closed, and one for each limit. `operators/tests/routes.test.ts` shows how.
4. Keep its tests in its own `tests/` folder, with the helpers only tests use. What they read is in `tests/fixtures/`. A folder inside a feature has its own `tests/` too. `npm run api:test` finds them by itself, and the server's image copies the whole folder.
