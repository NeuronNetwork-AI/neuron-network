# Moderation

Says what text people may write into the story, a chat or a name.

```js
if (blocked(name)) throw new Error("that name can't be used");
const question = cleanText(typed);
if (!question.ok) throw new Error(question.message);
```

| Name | What it does |
|---|---|
| `blocked` | Whether text holds a word the story won't take, however it's spelled |
| `plain` | Lowercase text with the usual stand-ins put back ("sh1t", "neur0n") |
| `cleanText` | Text as it will be asked: trimmed, `TEXT_MIN` to `TEXT_MAX` characters, or a refusal with a `code` and words for the person |

Each feature adds its own rules, such as what a name can't be.

## Must not

- Know any feature or its routes. A caller turns a refusal into its own error.
- Keep or log what someone wrote.
