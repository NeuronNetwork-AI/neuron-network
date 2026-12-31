# Settings

Reads what the server was told when it was started, once, and checks it. What each setting is for is in the [deploy guide](../deploy/README.md).

## How a setting is written

- An option, such as `--port 4174`, wins over its variable, such as `PORT=4174`. An empty variable isn't set.
- A switch is on when its option is there, or when its variable is `1`. Any other spelling is off.
- Two differ: `LANE_WRITE_HERE` is on unless it is `0`, and `STORY_DEBUG` is on with any value, `0` included.
- An option with no value counts as 1 where a number is wanted. `--host` alone means every address.

## What may surprise you

- A wrong setting stops the start by name. A few go unnoticed: a pause, season, count of turns or size of the reports' log that isn't a number means no pause, no season, no turns or no limit. `PAGES_ID`, `PAGES_PRIORITY` and `--seed` aren't checked either.
- The lane's rules can't change once the lane starts, so a wrong one is refused before that.
- Logs are kept beside the saved story (`TERMINAL_STATE`), so one volume holds them.
- Checkpoints to Solana need a kept chain.
- `SETTLEMENT_RPC_URL` stays in the environment, where the node reads it, so a key in it is never written to disk or passed on.
- The reports' log stops growing at 1 GB, which a flood of new keys would need a week to fill.
- The wallet gate checks its own settings later.

## Must not

- Say what a key, or an address with a key in it, holds. An error names the setting only.
- Write a file or start anything.
- Be read twice. A test fails if another file of the server reads `process.env`.
