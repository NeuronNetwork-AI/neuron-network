# Private

A reader's question that is never written on the chain. Two machines the team approved write the answer, it goes only to the person who asked, and a receipt is kept that lets them prove the answer later.

## Files

| File | Its job |
|---|---|
| `machines.cjs` | The list of machines the team approved, read again when it changes |
| `account.cjs` | A question in the shape a machine takes work in: a model lane conversation that waits on an answer |
| `link.cjs` | Hands a question to a machine over the link it already has with the terminal, and takes its answer |
| `receipt.cjs` | The salted fingerprint of an answer, and the log of receipts |

Run its tests with `node --test 'apps/terminal/private/*.test.cjs'`.

## Must not

- Log, keep or write to disk a question or an answer.
- Pass a private question's words or answer on to the node.
- Read `process.env`. Settings are passed in.
