# Moderation: what text people may write

It decides which words are refused in a question, a chat, a name or the model's own lines, which disguises are seen through, and which characters a question may hold.

```js
if (blocked(name)) throw new Error("that name can't be used");
const question = checkQuestion(typed);
if (!question.ok) throw new Error(question.message);
```

Each feature adds its own rules, such as what a name can't be.

## Why it is strict

- A question goes into the model's prompt and onto a public page, and a small model repeats what it is told. So a question holds only letters, digits and simple punctuation, and no link, long number or very long word, which keeps out chat templates and addresses in one piece.
- The live story is a children's story on our own site, and its characters must never talk up a token.
- No list catches everything. This one sees through capitals, digits that stand in for letters, and a listed word split into pieces of one or two letters when no other short word stands beside it. Only the worst words are also found inside a longer word.

## Must not

- Load a feature or know its routes. A caller turns a refusal into its own error. The words of a refused question do name the story, the only place that asks one.
- Keep or log what someone wrote.
