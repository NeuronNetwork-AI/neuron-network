# Record

Keeps a log that only grows, where each entry names the hash of the one before. The story, readers' picks, profiles and operators' reports are kept this way.

```js
const log = new Transcript(file);
log.add({ type: "line", n: 1, who: "lily", line: "Hello." });
check(file).problems; // [] when nothing was changed, removed or moved
```

| Name | What it does |
|---|---|
| `Transcript` | Opens a log, adds entries to it, and gives its size and fingerprint |
| `each` | Reads a log's entries, oldest first |
| `check` | Reads a copy and lists what is wrong with it |
| `copyLog` | Fetches what a copy is still missing from the server |
| `arg`, `outFile` | What the backup scripts read from the command line |

A stop in the middle of a write leaves part of an entry, which is dropped at the next start.

## Must not

- Know what an entry says. Each feature reads its own.
- Shorten or rewrite a log.
