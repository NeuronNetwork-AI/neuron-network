# Append log

Keeps a log that can only grow, where each entry names the hash of the one before.

So the hash of the last entry is a fingerprint of the whole file: two copies that end with the same one hold the same entries. The story, readers' picks, profiles and operators' reports are kept this way.

## What may surprise you

- `add` answers false when the entry couldn't be written, so its caller has to look.
- A stop in the middle of a write leaves part of an entry, which is dropped at the next start. Nobody has been given it, because only whole entries are served.
- Only one process may write a log at a time, and only one may bring a copy of it up to date.
- `tests/fixtures/` holds a log written by the code that wrote the live server's logs. Those can't be made again, so every version has to write the same bytes.

## Must not

- Act on what an entry says. Each feature reads its own. The one exception is `checkLog`, which also counts the story's lines and passed turns.
- Shorten or rewrite a log, or a copy of one, beyond the part of an entry that a stop or a failed write left behind.
