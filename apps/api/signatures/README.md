# Signatures

Says whether a wallet really signed a message, and makes and reads the words it signs.

```js
if (!verifySignature(message, signature, wallet)) throw new Error("not the wallet's signature");
```

`walletBytes(address)` gives an address's 32 bytes, or null when it isn't one.

`newWords` makes the words for one action on one site and chain, `wordsToSign` gives them as text and as the fields a wallet with its own sign-in wants, and `readWords` reads the text back, or gives null. The form is in [outside-cards.md](../../../docs/outside-cards.md#the-words-a-wallet-signs).

## What may surprise you

- `readWords` takes a text only if building it again gives the same text, so there is one way to write each set of words.
- The node reads the same examples in its tests. Change the form in both, or neither.

## Must not

- Decide whether words count. Each feature checks the site, the action, the chain and the time itself.
- Hold a key.
