# Scripts for the terminal's records

Run by a person, never by the server. A backup asks the live site unless `--url` names another place, and the two scripts for pages need `--rpc`.

| Script | What it does |
|---|---|
| `story-backup.cjs` | Brings a copy of the story's record up to date, and checks it |
| `asks-backup.cjs` | The same for readers' questions |
| `picks-backup.cjs` | The same for readers' picks |
| `profiles-backup.cjs` | The same for readers' profiles |
| `pages-check.cjs` | Reads the story back from Solana, and checks it |
| `pages-post.ts` | Posts the pages of the story that are due, or starts its record on Solana with `init`. It signs with the key it is given and pays the fees |
| `contract.ts` | Writes `apps/api/contract/openapi.json` and the site's types from the routes. Asks no site: run it with `npm run api:contract` after changing a route |
| `contract-breaks.sh` | Fails if the contract would break a page or a program that worked with the one at a git ref, such as `origin/staging`. Needs Docker |

The four backups write to `~/.config/neuron/` unless `--out` names a file. Each one loads a feature only through its index file. `options.cjs` reads what is given on the command line, and `finish.ts` ends a command once its words are out.
