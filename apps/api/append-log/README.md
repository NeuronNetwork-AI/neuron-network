# Append log

Keeps a log that can only grow, where each entry names the hash of the one before.

```js
const log = new AppendLog(file);
log.add({ type: "line", n: 1, who: "lily", line: "Hello." });
checkLog(file).problems; // [] when nothing was changed, removed or moved
```

The story, readers' picks, profiles and operators' reports are kept this way, one JSON entry per line of a file. `prev` is the sha256 of the exact bytes of the entry before, so the hash of the last entry is a fingerprint of the whole file. Two copies that end with the same fingerprint hold the same entries.

A stop in the middle of a write leaves part of an entry, which is dropped at the next start. Nobody has been given it, because only whole entries are served. An entry that can't be written is taken back out, and `add` answers false.

Only one process may write a log at a time, and only one may bring a copy of it up to date.

`tests/fixtures/` holds a log written before this module was TypeScript. The live server's logs were written by the same code and can't be made again, so the tests hold every version to those bytes.

## Must not

- Act on what an entry says. Each feature reads its own. The one exception is `checkLog`, which also counts the story's lines and passed turns.
- Shorten or rewrite a log, or a copy of one, beyond the part of an entry a stop or a failed write left behind.
