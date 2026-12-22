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
| `pass`, `refuse` | Hand a request on to the node, or turn it down |

## Must not

- Know any feature, its routes or its rules.
- Count calls. The caller passes `allowed` in.
