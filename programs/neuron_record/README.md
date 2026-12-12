# neuron_record

Keeps the live story on Solana, a page at a time.

The story's driver keeps every line the cast writes in one file that only grows, each entry naming the hash of the one before ([llm/transcript.cjs](../../llm/transcript.cjs)). About once an hour it posts the entries written since the last page as the next **page**: which entries, their turns, the file's fingerprint at the page's last entry, and the lines themselves as text ([llm/pages.cjs](../../llm/pages.cjs)). The program makes the pages one unbroken line:

- **In order:** a page must be the next number, start at the entry after the last page's last entry, and name the file fingerprint the last page ended on.
- **The text is checked as it arrives:** it comes as transaction data in pieces of 900 bytes (the last piece is what is left). Each piece must start where the text so far ends, so a piece that lands twice is refused, and each is folded into the page's text hash: 32 zero bytes, then `hash = sha256("neuron-record-text-v1" ‖ hash ‖ piece)` for every piece. The pieces are a fixed size so the hash depends on the text alone.
- **Tamper-evident:** a page counts only once it is closed with all of its text. Closing folds it into a hash chain, `head = sha256("neuron-record-page-v1" ‖ prev ‖ header ‖ text hash)`, where `header` is the page's 136 bytes as they were sent. `head` stays in the record's account, so the pages can't be reordered, dropped or swapped later without it showing.

One `StoryRecord` PDA per story: `["record", id u64 LE]`. It holds the number of pages, the next entry, the last page's header and text hash, `head`, and the page being written if one is open. The text itself is in the transactions, not in an account, which is why a page costs only its fees.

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

What the model was asked, a reader's own question and wallet address, seeds and transaction ids are **not** in the text. They stay in the file, and the page carries the file's fingerprint (`record_head`), so a copy of the file can still be checked against Solana.

## What it proves, and what it doesn't

The text was on Solana by the time of the page's transactions, and it hasn't changed since. Anyone can read the story from Solana's history without our servers and check it against the account: `node llm/pages-check.cjs --rpc <Solana RPC URL>` (add `--record` with a copy of the file to check that too, `--print` to read the story).

It is the recorder's account of the story. A page doesn't show that the model wrote those words: re-running the chain's blocks does that. A page that was wrong when it was posted stays wrong: the program has no way to take a closed page back.

The text is in Solana's transaction history, which archive nodes keep; the network's validators don't promise to keep old transactions for ever. What stays in the account for good is `head`, which the whole text can be checked against. A test network's history is not kept the way the main network's is.

Reading the text back therefore needs a node that still has the record's transactions. From a node that has lost the early ones, `pages-check.cjs` says so, reads and checks the pages it can, and stops with exit code 2. With `--record` it then checks the account another way, which needs no history at all: the file, cut into pages the way the driver cuts it, must give the account's `head`. The program only folds a page into `head` after hashing the text it was sent, so the same `head` means the same pages, word for word. A local test validator keeps only a few minutes of transactions, so this is what a check against one usually comes to.

## Cost

Counted from the real record: its first 160 hours are 160 pages and 4.3 MB of text, which take 5,184 transactions (for each page one to open, one for each 900 bytes, one to close). That is 32 transactions an hour on average and 39 in the busiest hour, and 0.026 SOL in fees for all of them at Solana's base fee, about 0.004 SOL a day. The record's account takes a one-time deposit of 0.0047 SOL.

**Interface note:** the driver reads `StoryRecord` by raw byte offset and builds `PageHeader` by hand. Field order is fixed; a Rust unit test, `llm/pages.test.cjs` and `tests/neuron_record.ts` check the offsets and that the driver's hashes are the program's.

## Tests

`cargo test -p neuron_record --lib` (the header's bytes, both hashes against the driver's values, every field moves the chain, byte layout), `tests/neuron_record.ts` (7 tests, on a local validator: upgrade-authority-only initialize, the hashes the driver expects, the order rules for pages and for text, abandoning a page, admin and recorder changes, and the driver posting a file and reading it back from Solana's history, including a stop in the middle of a page and a copy of the file with one word changed), and `llm/pages.test.cjs` (the driver against the same rules in memory, and the check: from all of the history, from a node that has lost the first pages, and from the file and the account alone).
