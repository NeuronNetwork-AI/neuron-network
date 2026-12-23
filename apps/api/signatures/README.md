# Signatures

Says whether a wallet really signed a message.

```js
if (!verifySignature(message, signature, wallet)) throw new Error("not the wallet's signature");
```

`walletBytes(address)` gives an address's 32 bytes, or null when it isn't one.

## Must not

- Know what a message says. Each feature reads its own.
- Hold a key.
