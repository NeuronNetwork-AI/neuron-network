# Append log

Keeps a log that can only grow, where each entry names the hash of the one before.

```js
const log = new Transcript(file);
log.add({ type: "line", n: 1, who: "lily", line: "Hello." });
check(file).problems; // [] when nothing was changed, removed or moved
```

The story, readers' picks, profiles and operators' reports are kept this way, one JSON entry per line of a file. `prev` is the sha256 of the exact bytes of the entry before, so the hash of the last entry is a fingerprint of the whole file. Two copies that end with the same fingerprint hold the same entries.

| Name | What it does |
|---|---|
| `Transcript` | Opens a log, adds entries to it, and gives its size and fingerprint |
| `each` | Reads a log's entries, oldest first |
| `check` | Reads a copy and lists what is wrong with it |
| `copyLog` | Fetches what a copy is still missing from the server |
| `arg`, `outFile` | What the backup scripts read from the command line |

A stop in the middle of a write leaves part of an entry, which is dropped at the next start. Nobody has been given it, because only whole entries are served. An entry that can't be written is taken back out, and `add` answers false.

`fixtures/` holds a log written before this module was TypeScript. The live server's logs were written by the same code and can't be made again, so the tests hold every version to those bytes.

## Must not

- Know what an entry says. Each feature reads its own.
- Shorten or rewrite a log, or a copy of one.
