# The list of approved machines

Before a question leaves a device, the device reads which sealed machines are approved today, and locks the question only for those ([#106](https://github.com/NeuronNetwork-AI/neuron-network/issues/106)). **Nothing uses this yet, and the list doesn't exist on Solana yet.** Making its entries belongs to #112, #113, #115 and #116. This is the device's side, built with stand-in entries, next to the [lock](../README.md).

```ts
const registry = new Registry([serviceAt(oneUrl), serviceAt(anotherUrl)], program); // keep it: later reads are smaller
const approved = approvedFor(model, await registry.read(), rules, now);
await lockQuestion(question, approved.map(asMachine));
await acceptAnswer(asked, answer, delivered, approved.map(asRegistryEntry)); // the same entries as when it was locked
```

A sealed machine keeps its lock keys in a `MachineKeyring`. After `replace`, the old key opens questions that were already waiting, for 24 hours, and is then dropped.

## What a device can count on

- **One lying server can't give it a false key.** An entry counts only when two services show the same fingerprint of it.
- **One lying server can't choose who is asked.** A service that hides machines could leave only the ones it wants, or give one person a list like nobody else's. If two lists differ in more than one entry, or one in twenty when there are more, nothing is sent.
- **With three services, one that lies or is down stops nobody.** Two that agree are enough. With two services, one that lies or is down means no private questions until it is fixed.
- **Nobody learns which model is about to be asked.** The device asks for every machine there is, and the code that asks is never told the model. Which entries it fetches again shows only how old its copy is.
- **An entry stops counting at once when** it ran out, was ended, or shows software, a place or a model that the app's rules don't approve. `whyNot` says which.

Two services with different addresses can still belong to one company. Whoever sets the addresses has to pick two that don't.

## How the list is read

1. The device asks each service for the 32-byte fingerprint of every entry, and nothing else.
2. It finds two services whose lists match.
3. It fetches the entries it doesn't have yet, from any service. It works out each fingerprint itself, so it doesn't matter who sent the entry. A wrong one is fetched again from the next service.

The ticket has the device fetch the whole list from two services each time. Measured on a real Solana validator on a laptop, with 1,000 machines:

| | Data |
|---|---|
| Two whole lists, each time (worked out) | about 4.3 MB |
| This, for the first question | 2.5 MB |
| This, for each question after | 0.5 MB, and less when the service compresses |

## What this asks of the program (#112)

Nobody has settled how an entry is stored yet. This is the layout the code reads now, all numbers little-endian. Only `entry.ts` and the test helper know it.

| At | Bytes | What |
|---|---|---|
| 0 | 8 | The kind of account, as Anchor writes it for `SealedMachine` |
| 8 | 32 | **The fingerprint:** SHA-256 of everything after it, written by the program each time the entry changes |
| 40 | 32 | The machine's signing key |
| 72 | 1,216 | Its lock key |
| 1,288 | 32 | The measurement of its software |
| 1,320 | 8 + 8 | When the entry starts and runs out, in seconds |
| 1,336 | 2 + 2 | The provider's number and the data center's |
| 1,340 | 1 | 0, or 1 once it was ended |
| 1,341 | 1 + 32 each | How many models, then their fingerprints |

- **The fingerprint is what makes this work for many machines.** Without it each device has to fetch everything twice.
- **One account for each machine, replaced each day.** If old entries stayed in the same list, a year of 1,000 machines would be 365,000 entries for every device to read. The history that old receipts need belongs somewhere else (#109).
- **Machines that take no questions** (#113) need another kind of account, so no device ever sees them here.
- The processor and card kinds go in once #112 and #113 say how. The device decides nothing by them.

## The key that signs tokens

[Tokens](../tokens/README.md) hide who asks only if everybody's are signed with one key. `TokenKeys` reads that key from the same program:

```ts
await new TokenKeys(services, program).confirm(keyTheSiteShows, now); // throws unless it is the one for everybody
```

- Two services have to show it alike, as with the machines.
- Two keys for the same time are both refused, because each could be meant for one person.
- A key counts for five minutes before and after its time, because clocks differ.

The layout it reads now, numbers little-endian. Only `token-key.ts`, `service.ts` and the test helper know it:

| At | Bytes | What |
|---|---|---|
| 0 | 8 | The kind of account, as Anchor writes it for `TokenKey` |
| 8 | 32 | The key |
| 40 | 8 + 8 | When it starts and runs out, in seconds |
| 56 | 1 | 0, or 1 once it was ended |

The program has to accept one key for each period, and close old ones, so that the list stays short.

## What the research found, 2026-12-29

- **Comparing copies from several places is the known way** to make sure everyone gets the same key. An IETF draft for [consistency mirrors](https://datatracker.ietf.org/doc/html/draft-ietf-privacypass-consistency-mirror-00) does it, and [another](https://datatracker.ietf.org/doc/html/draft-ietf-privacypass-key-consistency-00) explains the danger: a key shown to one person only singles them out.
- **Solana can send part of each account.** [`getProgramAccounts`](https://solana.com/docs/rpc/http/getprogramaccounts.md) takes a slice, which cuts the data and not the number of accounts. Some providers refuse the call without a filter, so this one has one.

## Still to do in #106

- The entries themselves, and everything that proves a machine is what it says (#112, #113, #115, #116).
- Reading the app's rules from Solana (#140). Here they are handed in.
- Whether this read should go through the forwarders of #107. A service sees that somebody at this address reads the list, though not why.
- Keeping the entries between visits, so that a page that was closed doesn't start from nothing.
- The check of an entry's full proof, in the kit and on the command line.
