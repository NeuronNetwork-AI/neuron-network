# Tokens

What pays for a private question without saying who asked ([#132](https://github.com/NeuronNetwork-AI/neuron-network/issues/132)). **They can't be bought yet, and private questions are off.** Until they can, a site gives them out for nothing, five at a time, to as many as its limit by address allows.

1. The device makes five numbers up, blinds them, and sends them to `/feed/private/tokens`.
2. The site signs them with one key for everyone, and proves it used that key.
3. The device takes the blinding off. What is left is five tokens the site has never seen.
4. Each question carries one or more, by its size. The site can tell that it signed them, and not when or for whom.

| A question sent as | Costs |
|---|---|
| 16 KB | 1 token |
| 64 KB | 2 |
| 256 KB | 3 |
| 1 MB | 5 |

A question carries the whole conversation, so a long one moves up a size. These numbers are a starting point, not worked out from what a machine spends. Each app's rules will set them (#140).

## What can be counted on

- **A token can't be matched to who got it.** That holds even for somebody who keeps everything the site ever saw. It takes one thing for granted: that everybody was shown the same key. See the next point.
- **A key made for one person is refused.** A dishonest site could show somebody a key of their own, and then know their tokens. So before it asks for tokens, the device [compares the site's key](../registry/README.md#the-key-that-signs-tokens) with the one posted on Solana for everybody. With any other key it asks for nothing.
- **A token is good once.** The same question sent again after a lost answer costs nothing more. A question the site had no room for, or one paid with too few or too many, doesn't use any up.
- **The number of tokens says nothing new.** The site sees a question's size anyway, and the price follows from that alone. The number is exact, so nobody stands out by paying more.
- **What was paid for can't grow.** A waiting question can be locked again for other machines, but only at the size it had.
- **Everybody gets five at a time,** so nobody stands out by how many they take. Five pays for one question of any size, so a page that got them when it opened has enough for the first one.
- **Nothing is written down.** The key and the numbers of spent tokens are in memory only. A key signs for a day, or for 500,000 tokens if that comes sooner, and its tokens are good until the next key is replaced too. After a restart, a device gets new ones by itself.

## What can't be, yet

- **That the key is posted.** The program that posts it doesn't exist yet (#113), so the check runs against stand-ins. The site's trial page has no list to read, takes the site's word for the key, and tells people not to type anything private.
- **The time.** Somebody who gets tokens and asks a second later can be guessed at. A long question asked with too few left makes the device get five more just before. A page should call `purse.fill()` when it opens, and not when the person asks.
- **The address.** The site sees who gets tokens. It sees where a question comes from too, unless it goes through a [forwarder](../ways/README.md).

## What it is made of

[Privacy Pass](https://www.rfc-editor.org/rfc/rfc9578), with tokens of type 5: a VOPRF over ristretto255 with SHA-512, signed in batches with one proof ([draft-ietf-privacypass-batched-tokens-09](https://datatracker.ietf.org/doc/draft-ietf-privacypass-batched-tokens/)). Requests, answers and tokens are the draft's bytes, in base64. `tests/token-examples.json` holds five of the draft's own worked examples, and the code agrees with them.

- **Why this kind.** Only the site checks tokens, so the kind anyone can check isn't needed, and it is much slower to sign. The ticket says the same.
- **Why the batch draft.** One request and one proof for five tokens. The draft isn't a finished standard, so compare it again before anything real depends on it.
- **The curve maths** is `@noble/curves` 2.5.2, which has this built in. The rest of the repo uses version 1, so it is installed beside it as `noble-curves-2`.
- **The challenge** in every token is the same fixed one, so it can't be used to tell people apart.

On an Apple laptop the device needs 11 ms for five tokens, the site 6 ms to sign five and 2 ms to check one.

## Still to do (#132)

Buying with SOL, USDC and NEURON through Helius's rings, refunds, and paying the machines. Each of those needs a decision, or something of Helius's that isn't on the main network yet.
