# Moderation: what text people may write

It decides which words, disguises and characters are refused in a question, a chat or a name.

```js
if (blocked(name)) throw new Error("that name can't be used");
const question = cleanText(typed);
if (!question.ok) throw new Error(question.message);
```

Each feature adds its own rules, such as what a name can't be.

## Why it is strict

- A question goes into the model's prompt and onto a public page, and a small model repeats what it is told. So a question holds only letters, digits and simple punctuation, with no room for a link, an address or a chat template.
- The live story is a children's story on our own site, and its characters must never talk up a token.
- No list catches everything. This one sees through digits that stand in for letters, and through words split into pieces of one or two letters. It sees through no other disguise.

## Must not

- Know any feature or its routes. A caller turns a refusal into its own error.
- Keep or log what someone wrote.
