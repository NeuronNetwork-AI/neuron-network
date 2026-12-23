# Settings

Reads what the server was told when it was started, once, and checks it.

A setting is an option on the command line, such as `--port 4174`, or a variable of the environment, such as `PORT=4174`. What each one is for is in the [deploy guide](../deploy/README.md).

## Use it

```ts
const settings = readSettings();
```

Every other module is given its part of `settings`. A setting that can't be used throws an error that names it, before anything starts. The few that are taken as they are stand under [Why it is so](#why-it-is-so).

| File | What it reads |
|---|---|
| `index.ts` | The door |
| `options.ts` | How an option or a variable is written, and which one wins |
| `story.ts` | The model, the story's turns, and its pages on Solana |
| `web.ts` | The address the server listens on, and the pages of other sites that may call |
| `chain.ts` | Where the chain is kept, its snapshots, and its checkpoints to Solana |
| `lane.ts` | The model lane, the machines that may write on it, and the gate's word to the node |
| `files.ts` | Where each log and file is |
| `settings.ts` | The rest, and all of them together |

## How a setting is written

- An option wins over its variable.
- A switch is on when its option is there, whatever follows it, or when its variable is `1`. Any other spelling is off.
- Two are written another way. `LANE_WRITE_HERE` is on unless it is `0`. `STORY_DEBUG` is on with any value, `0` included.
- An empty variable is one that isn't set.
- An option with no value after it, or with another option after it, counts as 1 where a number is wanted. `--host` then means every address.

## Why it is so

- Logs are kept beside the saved story (`TERMINAL_STATE`), so one volume holds them all. Operators' reports are about a chain, so without a saved story they go beside a chain that carries on.
- Checkpoints need a kept chain, because they are of one chain that carries on.
- The address of Solana in `SETTLEMENT_RPC_URL` stays in the environment, and the node reads it there. A key in it is never written to disk or passed on.
- The lane's rules are read by the chain once, when the lane starts, and can't be changed after. So a wrong one is refused before the chain takes it on for good.
- `LANE_FROM_SLOT`, `LANE_MAX_POSITIONS`, `LANE_GATE_SECONDS` and the keys of machines are checked even while the lane is off, as they always were.
- The numbers that the node would refuse are refused here by their name, and only where the node would be given them.
- A pause, a season, a count of turns or a size of the reports' log that isn't a number has always been taken: no pause, no season, no turns, no limit. A server that starts with one today still starts.
- `PAGES_ID`, `PAGES_PRIORITY` and `--seed` aren't checked either, and the wallet gate checks its own settings when it opens, after the chain.
- A port isn't checked while a story is recorded, because nothing listens then.
- The reports' log stops growing at 1 GB. Ten operators add about 33 MB a month, and a flood of new keys would need a week to fill it.
- The wallet gate reads its own settings, because the names of its providers are part of the names of its variables. It is given only the variables that are its own.

## Must not

- Say what a key, or an address with a key in it, holds. An error names the setting and not its value.
- Write a file or start anything.
- Be read twice. No other file of the server reads `process.env`.

Run its tests with `node --test 'apps/api/settings/tests/*.test.ts'`.
