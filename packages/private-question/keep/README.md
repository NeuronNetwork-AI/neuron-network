# Keeping a conversation

By default a private conversation is gone when the page closes. Somebody who wants to keep it gets one file, locked with a passphrase they choose ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). Private questions are still rolling out, so only a trial uses it.

```ts
const file = await keepConversation(answers, passphrase); // text to save: every question, answer and receipt
const answers = await openConversation(file, passphrase); // or it throws, and says why
new PrivateConversation({ ..., said: saidIn(answers) }); // goes on where it stopped
```

- **Nobody can open it without the passphrase, and it can't be reset.** It never leaves the device.
- **The file shows about how long the conversation is, and nothing else.** Its size is 16 KB or a doubling of that, up to 32 MB, before it is written as text.
- **A changed file doesn't open.** It gives the same message as a wrong passphrase, because the two can't be told apart.
- **Every answer in it is checked again:** both signatures, and that the words are the signed ones. So a file somebody made up can't show an answer no machine signed. Whether the machines were approved isn't looked at again.

## The format

JSON with `version` 1, `kind` `neuron-private-conversation`, a random 32-byte `salt` and `locked`, both in base64.

`locked` is AES-256-GCM with a nonce of zeros. Its key is PBKDF2 with HMAC-SHA-256 and 600,000 rounds, from the passphrase in Unicode's NFKC form and the salt. Each file has its own salt, so no key locks two files. Inside: a 4-byte big-endian length, a JSON list of [shown answers](../receipt/README.md), then zeros.

## What was decided, 2026-12-29

The ticket left open how to lock it.

- **A passphrase, not a wallet's signature.** Asking a wallet to sign would tell it that this person asks privately, and some wallets don't give the same signature twice.
- **A file, not the browser's storage.** It can move to another device, a shared computer keeps no sign of it, and clearing the browser doesn't lose it.
- **At least 12 characters.** Whoever finds the file can try passphrases on their own computer for as long as they like. The rounds make each try slow, and a short passphrase would still fall.
- **PBKDF2, because browsers have it built in.** Argon2 is harder to attack with graphics cards, and would mean loading code for it into the page.
