# neuron_record

Keeps the live story on Solana, a page at a time, in one unbroken line, so anyone can read it back and check it from Solana alone.

The story's server keeps every line in [an append-only file](../../apps/api/append-log/README.md). About once an hour it posts the new lines as the next page ([how to switch that on](../../apps/api/deploy/README.md#the-story-on-solana)). The text itself is in the transactions, not in an account, so a page costs its fees and nothing more.

A page must be the next number, start where the last one ended, and arrive whole. Every closed page is folded into one hash, `head`, that stays in the record's account, so pages can't be reordered, dropped or swapped later without it showing. The formats and hashes are in [src/state](src/state).

## What it proves, and what it doesn't

The text was on Solana by the time of the page's transactions, and it hasn't changed since. Anyone can read the story back from Solana and check it against the account:

```bash
node apps/api/scripts/pages-check.ts --rpc <Solana RPC URL>    # --print shows the story
```

- It is the server's account of the story. A page doesn't show that the model wrote those words: running the chain's blocks again does that.
- A page that was wrong when it was posted stays wrong. The program can't take a closed page back.
- Solana's validators don't promise to keep old transactions for ever, and a test network's are kept less well than the main network's. `head` stays in the account for good. Reading the text back needs a Solana node that keeps the transactions. From one that has lost some, the script checks the pages it can and stops with exit code 2.
- With `--record <a copy of the file>`, the script checks the account without any of Solana's history: the file, cut into pages the same way, must give the same `head`. That is enough, because the program folds a page in after hashing the text it was sent, never before.

What the model was asked, a reader's own question and wallet address, seeds and transaction ids are not in the text. They stay in the file, and each page carries the file's fingerprint.

## Cost

The story's first 160 hours are 160 pages and 4.3 MB of text. They take 5,184 transactions, 32 an hour on average and 39 in the busiest hour, and 0.026 SOL in fees at Solana's base fee, about 0.004 SOL a day. The record's account takes a one-time deposit of 0.0047 SOL.

## Must not

- Let anyone but the key that can upgrade the program start a record. Otherwise someone could take the story's address first.
- Change the order of the fields in `PageHeader` or `StoryRecord`. The server builds one and reads the other byte by byte, and the hashes are taken over them. Add new fields at the end of `StoryRecord`, and nowhere else.

`set_recorder` stops the old posting key at once. A page it left open stays open, for the new key to finish or drop (`abandon_page`).

## On devnet

It is on Solana's test network at [`B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T`](https://explorer.solana.com/address/B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T?cluster=devnet) since 2026-12-12 (265,352 bytes, SHA-256 `f8096765bc25ee33270b317bc88d3b922e73de75f7880a80653d6580d4b47360`). The key that can upgrade it is the one that holds the other programs there.

Two records are there, both posted by [`HR7bLKbn1kM9B4QsCWJArA5aLFXxxSSwP5nMAZhCbMLh`](https://explorer.solana.com/address/HR7bLKbn1kM9B4QsCWJArA5aLFXxxSSwP5nMAZhCbMLh?cluster=devnet):

- **The story's record**, number 1, at [`43GJz3bw4J5xNxvgVmXAEJ3Wq7HKERnQf66RoysNV6k2`](https://explorer.solana.com/address/43GJz3bw4J5xNxvgVmXAEJ3Wq7HKERnQf66RoysNV6k2?cluster=devnet). It begins at turn 97,931, the hour from 00:00 UTC on 2026-12-06. The hours before the switch-on of 2026-12-12 were posted later than they were written, and each page says when its lines were written. The server's list of posted pages is at [neuronnetwork.dev/feed/pages](https://neuronnetwork.dev/feed/pages).
- **A test record**, number 1000, at [`8EiPW4UoP7xc1SJKswtXieeGaVowLTK4SZr1pMWqG9qs`](https://explorer.solana.com/address/8EiPW4UoP7xc1SJKswtXieeGaVowLTK4SZr1pMWqG9qs?cluster=devnet), with the story's first two hours.

To read one back with no key, from Solana alone:

```bash
node apps/api/scripts/pages-check.ts --rpc https://api.devnet.solana.com --id 1000 --print
```

Without `--id 1000` it reads the story's record. The public address answers about one transaction a second and the story grows by a page an hour, so that takes longer every day.

### Building for devnet

Devnet takes the newer program format, sBPFv3. [neuron_allowance](../neuron_allowance/README.md#building-for-devnet) has the steps. For this program:

```bash
cargo build-sbf --arch v3 --manifest-path programs/neuron_record/Cargo.toml --sbf-out-dir target/deploy-v3
```

Deploy `target/deploy-v3/neuron_record.so` with `--program-id` set to the program's own key. The build leaves a new key beside the file, and the tool would use that one as the address.

## Tests

`cargo test -p neuron_record --lib`, `tests/neuron_record.ts` in `anchor test`, and `apps/api/story/pages/tests/pages.test.ts`, which holds the server to the same rules and hashes.
