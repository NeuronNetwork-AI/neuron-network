# Scripts for the terminal's records

Run by a person, never by the server. A backup asks the live site unless `--url` names another place, and the two scripts for pages need `--rpc`.

| Script | What it does |
|---|---|
| `story-backup.ts` | Brings a copy of the story's record up to date, and checks it |
| `asks-backup.ts` | The same for readers' questions |
| `picks-backup.ts` | The same for readers' picks |
| `profiles-backup.ts` | The same for readers' profiles |
| `pages-check.ts` | Reads the story back from Solana, and checks it |
| `pages-post.ts` | Posts the pages of the story that are due, or starts its record on Solana with `init`. It signs with the key it is given and pays the fees |
| `contract.ts` | Writes `apps/api/contract/openapi.json` and the site's types from the routes. Asks no site: run it with `npm run api:contract` after changing a route |
| `contract-breaks.sh` | Fails if the contract would break a page or a program that worked with the one at a git ref, such as `origin/staging`. Needs Docker |

The four backups write to `~/.config/neuron/` unless `--out` names a file. Each one loads a feature only through its index file. `options.ts` reads what is given on the command line, and `finish.ts` ends a command once its words are out. `backup.ts` holds what the four backups share.

## What a backup does

The server's logs only grow. A backup fetches what comes after the end of its copy, and never shortens or replaces it. If the server's log is shorter than the copy, nothing is fetched and it says so: the copy is then the only record of the rest.

It then reads the whole copy again and ends with code 1 if anything is wrong:

- Every entry follows the one before it. If the copy is as long as the server's log, the two fingerprints are the same.
- A signed entry says what its message says, and carries the wallet's signature.
- With a copy of the story (`--story`), a line that readers picked, or that a reader's character said, is that turn's line in the story.
- A character's visit or line comes after its wallet signed that character.

The server writes a line every few seconds, so the story has often moved on since the copy was made. The fingerprints are then compared the next time.

## How `pages-check.ts` works

It needs nothing from our servers. `pages-reading.ts` does the reading, and `tests/neuron_record.ts` uses it too. That suite is compiled by ts-node, which can't load a file with `import.meta` in it, so the command is a file of its own. It lists every transaction that touched the record's account, reads the pages out of them, and works out again what the program worked out: the hash of each page's text and the chain of pages. They must end on the fingerprint that the account holds.

- `--record` takes a copy of the story's file. Every page must be exactly what the file gives for the entries that the page names.
- `--out` writes the pages' text as it is on Solana, and `--print` prints the story.

Some nodes keep only the newest part of Solana's history. The pages from the first one they saw opened are then checked, and what comes before can't be read. With `--record` the account is checked in a way that needs no history: the file, cut into pages as the server cuts it, must give the account's fingerprint. The program only adds a page to that fingerprint after it hashed the text it was sent, so the same fingerprint means the same pages, word for word.

It ends with code 1 if something is wrong, and with 2 if nothing was wrong but not everything could be checked.

A public node asks for a pause when it is read too fast, in the HTTP status or in its answer. The check waits and tries again up to 12 times.
