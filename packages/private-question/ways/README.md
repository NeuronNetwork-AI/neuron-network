# Ways to the site

How a device's requests reach the site, without the site learning where they come from ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). **Private questions are off, and no forwarder has been chosen yet.**

A question goes to a forwarder, run by another company, which passes it on. The device locks each request for the site first. So the forwarder sees an address and locked bytes, and the site sees a request and the forwarder's address. Neither sees both.

```ts
const forwarders = new Forwarders(site, ["https://one.example/…", "https://two.example/…"]); // one for the visit
const way = forwarders.forOneQuestion(); // picks one of them at random
askPrivately({ way, purse: new Purse(straightTo(site)), ... });
```

## What can be counted on

- **It is the standard,** Oblivious HTTP ([RFC 9458](https://www.rfc-editor.org/rfc/rfc9458), with [RFC 9292](https://www.rfc-editor.org/rfc/rfc9292) inside). The code opens both halves of the RFC's worked example. A company that already runs a forwarder needs nothing from us but the address to pass requests to: `/feed/private/forwarded`.
- **The lock is the hybrid one** the question has too, so a forwarder that keeps what it carries can't open it later with a quantum computer.
- **There is no quiet way round it.** If the forwarder is down, the person is told. Nothing is sent straight to the site instead.
- **A forwarder can't speak for the site.** Only what comes back locked counts as the site's answer. What a forwarder says in the open is never shown to the person, never makes the device throw its tokens away, and makes it fetch the site's key again at most once for a question.
- **Sizes say little.** Each request and answer is filled up to a power of two, from 1 KB. Reading and stopping look the same.
- **The site's key changes each day,** is kept in memory only, and the one before it still works for a day. A device with an older one fetches the new one by itself.
- **Only asking, reading and stopping go this way.** Tokens are fetched straight from the site, because until they are paid for they are limited by address.

## What a forwarder still learns

That somebody at this address is using private questions, when, and about how long the answer was, from how long the device kept reading. The ticket's answer to the first two is a forwarder that passes requests on in batches, about once a second.

## What the research found, 2026-12-29

- **Two companies sell this:** [Cloudflare](https://developers.cloudflare.com/ohttp/relay/) and [Fastly](https://docs.fastly.com/products/oblivious-http-relay). The ticket wants two, so both are needed, or one of them and somebody else. Neither was tried here, only a stand-in.
- **A page in a browser** can use a forwarder only if it answers with the headers that let another site's page call it (CORS). Ask for that when choosing.
- **A version that streams** ([chunked OHTTP](https://datatracker.ietf.org/doc/draft-ietf-ohai-chunked-ohttp/)) isn't finished. The device reads once a second, so it isn't needed.

## Still to do

- Choosing the two forwarders, with an account and a price.
- **Everybody has to be shown the same key.** The device gets it from the site today, so a dishonest site could show one person a key of their own and recognise their requests. It belongs next to the machines' entries on Solana, like the [tokens' key](../tokens/README.md).
