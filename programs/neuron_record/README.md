# neuron_record

Keeps the live story on Solana, a page at a time, so anyone can read it back and check it from Solana alone.

The story's driver keeps every line the cast writes in one append-only file, each entry naming the hash of the one before ([apps/terminal/record/transcript.cjs](../../apps/terminal/record/transcript.cjs)). About once an hour it posts the entries written since the last page as the next **page**: which entries, their turns, the file's fingerprint at the page's last entry, and the lines themselves as text ([apps/terminal/story/pages.cjs](../../apps/terminal/story/pages.cjs)). The program makes the pages one unbroken line:

- **In order:** a page must be the next number, start at the entry after the last page's last entry, and name the file fingerprint the last page ended on.
- **The text is checked as it arrives:** it comes as transaction data in pieces of 900 bytes (the last piece is what is left). Each piece must start where the text so far ends, so a piece that lands twice is refused, and each is folded into the page's text hash: 32 zero bytes, then `hash = sha256("neuron-record-text-v1" ‖ hash ‖ piece)` for every piece. The pieces are a fixed size so the hash depends on the text alone.
- **Tamper-evident:** a page counts once it is closed with all of its text, and not before. Closing folds it into a hash chain, `head = sha256("neuron-record-page-v1" ‖ prev ‖ header ‖ text hash)`, where `header` is the page's 136 bytes as they were sent. `head` stays in the record's account, so the pages can't be reordered, dropped or swapped later without it showing.

One `StoryRecord` PDA per story: `["record", id u64 LE]`. It holds the number of pages, the next entry, the last page's header and text hash, `head`, and the page being written if one is open. The text itself is in the transactions, not in an account, which is why a page costs its fees and nothing more.

| Instruction | Signer | Notes |
|---|---|---|
| `initialize(id, recorder)` | admin = the program's **upgrade authority** | Stops anyone else from taking a story's address first (`NotUpgradeAuthority`). |
| `open_page(header)` | recorder | Errors 6001 `PageOpen`, 6003 `WrongPage`, 6004 `WrongEntry`, 6005 `EmptyPage`, 6006 `WrongRecordHead`, 6007 `BadTextLength` (1 byte to 1 MiB) |
| `write_text(index, offset, bytes)` | recorder | 6002 `NoOpenPage`, 6003 `WrongPage`, 6008 `WrongOffset`, 6009 `WrongChunk` |
| `close_page(index)` | recorder | 6010 `TextIncomplete`. Emits `PagePosted` with the header, the text hash and the new `head` |
| `abandon_page(index)` | recorder | Drops the open page so it can be started again. The record stays where the last closed page left it |
| `set_recorder(recorder)` | admin | The old key can't post from that moment. A page it left open stays open for the new one |
| `propose_admin` / `accept_admin` | admin, then the new admin | Two-step handover |

## What a page holds

The header (`PageHeader`, 136 bytes, little-endian, in this order): `index`, `first_entry`, `last_entry`, `prev_record_head`, `record_head`, `first_turn`, `last_turn`, `lines`, `chain_slot` (the last block of Neuron Network that wrote any of it), `from_ts`, `to_ts`, `text_len`. Every field comes from the story's file, so anyone with a copy of the file can work out the same header.

The text is one line per entry of the file, tab-separated:

| Line | Written for |
|---|---|
| `S` chain, genesis, program, model name, model sha256, next turn | the driver started (this is where a page names the model) |
| `C` chapter, opening | a chapter began |
| `L` turn, who, line | a line of the story, as readers saw it |
| `P` turn, who | a turn that gave no line |
| `X` type | anything newer |

What the model was asked, a reader's own question and wallet address, seeds and transaction ids are **not** in the text. They stay in the file, and the page carries the file's fingerprint (`record_head`), so a copy of the file can be checked against Solana.

## What it proves, and what it doesn't

The text was on Solana by the time of the page's transactions, and it hasn't changed since. Anyone can read the story back from Solana's history and check it against the account: `node apps/terminal/scripts/pages-check.cjs --rpc <Solana RPC URL>` (add `--record` with a copy of the file to check that too, `--print` to read the story).

It is the recorder's account of the story. A page doesn't show that the model wrote those words: re-running the chain's blocks does that. A page that was wrong when it was posted stays wrong: the program has no way to take a closed page back.

The text is in Solana's transaction history, which archive nodes keep; the network's validators don't promise to keep old transactions for ever. What stays in the account for good is `head`, which the whole text can be checked against. A test network's history is not kept the way the main network's is.

Reading the text back therefore needs a Solana node that keeps the record's transactions. From a node that has lost the early ones, `pages-check.cjs` says so, reads and checks the pages it can, and stops with exit code 2. With `--record` it then checks the account another way, which needs no history at all: the file, cut into pages the way the driver cuts it, must give the account's `head`. The program folds a page into `head` after hashing the text it was sent, never before, so the same `head` means the same pages, word for word. A local test validator keeps a few minutes of transactions, so this is what a check against one usually comes to.

## Cost

Counted from the real record: its first 160 hours are 160 pages and 4.3 MB of text, which take 5,184 transactions (for each page one to open, one for each 900 bytes, one to close). That is 32 transactions an hour on average and 39 in the busiest hour, and 0.026 SOL in fees for all of them at Solana's base fee, about 0.004 SOL a day. The record's account takes a one-time deposit of 0.0047 SOL.

**Interface note:** the driver reads `StoryRecord` by raw byte offset and builds `PageHeader` by hand. Field order is fixed; a Rust unit test, `apps/terminal/story/pages.test.cjs` and `tests/neuron_record.ts` check the offsets and that the driver's hashes are the program's.

## On devnet

The program is on Solana's test network since 2026-12-12 (slot 532422055, [transaction](https://explorer.solana.com/tx/zRgDKdAy4nhg1afrKmgYRCgtjNonKuV4EHHsYjnvPiTGWrpWhoTnRmVsWHPMwKNNZzVmqdHQQfMduencJL8R1dC?cluster=devnet)) at [`B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T`](https://explorer.solana.com/address/B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T?cluster=devnet). It is this folder built in the newer program format (265,352 bytes, SHA-256 `f8096765bc25ee33270b317bc88d3b922e73de75f7880a80653d6580d4b47360`). The key that can upgrade it is the one that holds the other programs there.

Two records are started there, both with the recorder [`HR7bLKbn1kM9B4QsCWJArA5aLFXxxSSwP5nMAZhCbMLh`](https://explorer.solana.com/address/HR7bLKbn1kM9B4QsCWJArA5aLFXxxSSwP5nMAZhCbMLh?cluster=devnet):

- **The story's record**, number 1, at [`43GJz3bw4J5xNxvgVmXAEJ3Wq7HKERnQf66RoysNV6k2`](https://explorer.solana.com/address/43GJz3bw4J5xNxvgVmXAEJ3Wq7HKERnQf66RoysNV6k2?cluster=devnet). The live story posts its pages here since 2026-12-12. The driver began with the record's first hour (turn 97,931, the hour from 00:00 UTC on 2026-12-06) and posts the hours written before the switch-on oldest first, six at a time, so those pages reached Solana later than the hour they hold. Each page's header says when its lines were written. The driver's own list of the pages it has posted, with every transaction that carried them, is at [neuronnetwork.dev/feed/pages](https://neuronnetwork.dev/feed/pages).
- **A test record**, number 1000, at [`8EiPW4UoP7xc1SJKswtXieeGaVowLTK4SZr1pMWqG9qs`](https://explorer.solana.com/address/8EiPW4UoP7xc1SJKswtXieeGaVowLTK4SZr1pMWqG9qs?cluster=devnet). On 2026-12-12 the driver posted the live story's first two hours to it from a copy of the record: turns 97,931 to 98,282, 348 lines and 36,586 bytes of text, in 46 transactions that cost 0.00023 SOL. Page 0 was [opened](https://explorer.solana.com/tx/3jAxHqWEzFUHdwpDWcLxzwvUo6RyPzxD2nDdyawKZWppP4PWwJ8t1JvXYgEXQH5Ysyq6vHcumTSP6qxtcEHNDoCf?cluster=devnet) and [closed](https://explorer.solana.com/tx/4ZQfdVqrruHnpCkoe98WpMPAiYJF1Eg7fHLiEyrxMd6M4NeAKHQUPygQp3DfZokEUom2hHD2opb66tfgMefwtwPP?cluster=devnet), then page 1 was [opened](https://explorer.solana.com/tx/5tAtwkiLV3xtwUnF1otmxQodBiAeqGHtTo1RaF8r7TpBLhpNbkcUft71gYrWvechoh2TSGjfmfA7ckA3gcoJvzCg?cluster=devnet) and [closed](https://explorer.solana.com/tx/2vfU6RRJjLnH17jUV9fKLNWw9wouQXqZndc2PNE5xqytmTDybk5MzPfJhB2dpSQuR53HRk8DUfMnbjjGfTEmbyGP?cluster=devnet). The text is in the instruction data of the transactions in between. Page 1 is a full hour, 37 transactions, and took 42 seconds.

Anyone can read either record back from Solana's public address, with no key, from Solana alone. This checks every page of the test record and prints the story:

```bash
node apps/terminal/scripts/pages-check.cjs --rpc https://api.devnet.solana.com --id 1000 --print
```

Without `--id 1000` it reads the story's record. That one grows by a page an hour, and the public address answers about one transaction a second, so it takes longer the more pages there are.

### Building for devnet

Devnet takes a deploy or an upgrade in the newer program format (sBPFv3), which `anchor build` with Solana CLI 3.0 doesn't make. [programs/neuron_allowance](../neuron_allowance/README.md#building-for-devnet) has the steps. For this program, with Solana CLI 4.3 or newer:

```bash
cargo build-sbf --arch v3 --manifest-path programs/neuron_record/Cargo.toml --sbf-out-dir target/deploy-v3
```

Deploy `target/deploy-v3/neuron_record.so` with `--program-id` set to the program's own key. The build leaves a new key beside the file, and the tool would use that one as the address.

## Tests

`cargo test -p neuron_record --lib` (the header's bytes, both hashes against the driver's values, every field moves the chain, byte layout), `tests/neuron_record.ts` (7 tests, on a local validator: upgrade-authority-only initialize, the hashes the driver expects, the order rules for pages and for text, abandoning a page, admin and recorder changes, and the driver posting a file and reading it back from Solana's history, including a stop in the middle of a page and a copy of the file with one word changed), and `apps/terminal/story/pages.test.cjs` (the driver against the same rules in memory, and the check: from all of the history, from a node that has lost the first pages, and from the file and the account alone).
