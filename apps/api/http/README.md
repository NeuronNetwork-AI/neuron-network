# HTTP

Reads a request and answers it, the same way in every feature of the terminal.

```js
const { body, status } = await postedObject(req);
if (!body) return sendJson(res, status, { error: "body", message: "..." });
```

| Name | What it does |
|---|---|
| `postedObject` | Reads a small JSON object, or says why it can't |
| `sendJson` | Answers with JSON that is never cached |
| `clientOf` | The caller's address, as the site passes it on |
| `sendLog` | Sends whole lines of a log from an offset |
| `allowance` | Makes the count of calls each viewer, and everyone together, may make in ten seconds |
| `pass`, `refuse` | Hand a request on to the node, or turn it down |
| `guarded` | Answers 500 when a handler fails, so one request never stops the server |
| `stopTaking` | Closes the server and the streams it holds open |

## Why it is so

- A viewer is told apart by `X-Real-IP`, which the host's edge sets and the site passes on, then by the first `X-Forwarded-For` address, then by the socket. A made-up address only splits one viewer's allowance. The total for everyone still holds.
- The node can turn a request down before it has read the body, so `pass` lets the rest of the body go by.
- `sendLog` sends whole lines only. A line is a few KB at most, so a chunk always holds one.
- A failed request is logged without its query, which can name a wallet.

## Must not

- Know any feature, its routes or its rules.
- Keep a count of its own. `apps/api/server.cjs` makes one with `allowance`, and every feature gets that one as `allowed`.
