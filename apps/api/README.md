# API server

The server behind the live site, one folder for each feature. A ticket about one feature changes that feature's folder.

[server.cjs](server.cjs) starts the server: it reads the settings, starts the chain, builds each feature and hands it its requests.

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
| [web/](web/README.md) | The one list of features that answer through the contract |
| [http/](http/README.md) | Reading a request, answering it, and how much each viewer may ask |
| [signatures/](signatures/README.md) | Whether a wallet signed a message |
| [moderation/](moderation/README.md) | What text people may write |
| [append-log/](append-log/README.md) | A log that can only grow, where each entry names the one before |
| [tests/](tests/README.md) | Starts the whole server, or checks how its features are connected |
| [scripts/](scripts/README.md) | Copies and checks what the live server keeps |
| [deploy/](deploy/README.md) | How the live server is built, started and set up. Its Dockerfile is still in [the root's deploy/](../../deploy/README.md) |

## Add or change a feature

1. Work in the feature's folder. Its page is in `apps/site/`, under the same name.
2. Let others use it only through its index file, `index.ts` or `index.cjs`. `doors.test.cjs` fails when a file reaches further in, `server.cjs` included.
3. Before you move code here, pin what it does now: a test for each route through its index file, with its cost and its answer when closed, and one for each limit. `operators/routes.test.cjs` shows how.
4. Keep its tests beside its code. `npm run api:test` finds them by itself, and the server's image copies the whole folder.
