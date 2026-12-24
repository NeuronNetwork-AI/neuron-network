# Scripts

Commands a person runs, never the server: they copy and check what the live server keeps, post the story to Solana, and write the contract.

## Backups

`story-backup.ts`, `asks-backup.ts`, `picks-backup.ts` and `profiles-backup.ts` each bring a copy of one log up to date and check it. They ask the live site unless `--url` names another place, and write to `~/.config/neuron/` unless `--out` names a file.

- A backup never shortens or replaces its copy. If the server's log is shorter than the copy, nothing is fetched and it says so: the copy is then the only record of the rest.
- It checks the whole copy each time and ends with code 1 if anything is wrong. Picks and profiles are also checked against the copy of the story, when there is one in the usual place. `--story` names another copy.
- The questions' log has no hashes from one entry to the next. Its backup checks the signatures, but doesn't prove that no entry is missing.
- The story often moves on while it is copied. The fingerprints are then compared the next time.

## Pages on Solana

Both scripts need `--rpc`.

- `pages-post.ts` signs with the key it is given and pays the fees. `init` starts the record.
- `pages-check.ts` needs nothing from our servers. It ends with code 1 if something is wrong, and with 2 if nothing was wrong but not everything could be checked. Some nodes keep only the newest part of Solana's history: `--record`, with a copy of the story's file, checks without it. [neuron_record](../../../programs/neuron_record/README.md) says why that is enough.

## Contract

`npm run api:contract` runs `contract.ts`. `contract-breaks.sh` compares the contract with the one at a git ref, such as `origin/staging`, and needs Docker. When to run them is in [contract](../contract/README.md).
