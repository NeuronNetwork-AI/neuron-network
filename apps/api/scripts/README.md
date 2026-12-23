# Scripts for the terminal's records

Run by a person, never by the server. Each one asks the live site unless `--url` or `--rpc` names another place.

| Script | What it does |
|---|---|
| `story-backup.cjs` | Brings a copy of the story's record up to date, and checks it |
| `asks-backup.cjs` | The same for readers' questions |
| `picks-backup.cjs` | The same for readers' picks |
| `profiles-backup.cjs` | The same for readers' profiles |
| `pages-check.cjs` | Reads the story back from Solana, and checks it |

The four backups write to `~/.config/neuron/` unless `--out` names a file. Each one loads a feature only through its index file. `options.cjs` reads what is given on the command line.
