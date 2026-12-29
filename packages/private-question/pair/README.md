# Two machines for each private question

Two sealed machines, picked at random, write the answer to each private question, and it counts only when both wrote the same one ([#108](https://github.com/NeuronNetwork-AI/neuron-network/issues/108)). **Nothing uses this yet.** It is tested with stand-in machines and with the [real program](../../model/private-machine/README.md), next to the [lock](../README.md) and the [receipt](../receipt/README.md) it needs. This folder is for the asker's device and the machines. [`relay/`](../relay/) is for whoever passes questions on.

```ts
const relay = new PrivateRelay(mostBytes); // each call below returns orders to carry out
relay.ready(machine); relay.gone(machine); relay.ask({ id, group, bytes }); relay.cancel(id); relay.aheadOf(id);
relay.refused(id, machine, now); relay.written(id, machine, now); await relay.signed({ question: id, attempt, signed }); relay.late(id, machine);

const signed = await signAnswer({ machine, key, group }, { fingerprints, model }, { machines, at }, now); // in a machine
const answer = new AgreedAnswer(answerKeys, [start, start]); // on the device
page.add(await answer.read(machine, piece)); // only words both machines have sent
await acceptAnswer(asked, answer, delivered, registry); // "good", or what is wrong
```

## What each side can count on

- **Nobody reads a word that only one machine wrote.** The device opens both answers and shows what is the same in both, so the page goes at the pace of the slower machine. It compares bytes, because two answers that differ can look the same.
- **The relay reads nothing, and learns no more about the length than the pieces show:** which of a few sizes the answer fits in. It gets one statement from each machine, after the last piece. It sees whether the two match, and nothing about what they say.
- **A relay that lies gains nothing.** The device works out the receipt from what it read itself. It refuses signatures that don't fit, a machine outside the group, and a machine that wasn't approved.
- **A machine can't pick its partner.** The relay picks the two at random among the free machines of the group the device picked at random.
- **A machine signs only for itself.** It refuses a pair it isn't in, a partner the question wasn't locked for, and a time more than 60 seconds from its own clock.
- **Questions start in the order they came in,** except that one whose machines are all busy doesn't hold up a later one whose machines are free. A question that goes back to the line keeps its old turn.

## When something goes wrong

| What happens | What is done |
|---|---|
| The two answers differ | Both machines are re-tested and get no question until they pass. A fresh pair without them is asked, up to three times. The person is told it is being checked again |
| A fresh pair agrees | The person gets the answer. An earlier machine that wrote something else to the same question is marked wrong, with three signatures as the evidence: its own and the pair's. One that signed for another question gets no mark, because its signature proves nothing about this one, but it stays out until it is re-tested |
| No fresh pair agrees | The person is told. Every machine involved is re-tested, and nobody is marked |
| A machine stops sending, leaves, or signs badly | It is marked late, and another free machine writes the answer from the start. The other one doesn't write again |
| Too few machines are free | The question waits, and the person can see how many are ahead. It never goes to one machine alone |
| Two machines say they can't read the question | The person is told, and nobody is marked. The device locked something they can't answer |
| One says so and the other writes an answer | Another writes in its place. The one that refused isn't marked, because a device can lock a question that only one machine can open. If its replacement refuses too, the person is told, so such a question can't go round the whole group |
| The group has too few machines left | The person is told |
| The person stops it | Both machines stop, and nobody is marked. There is no receipt for a stopped answer |

## What the research found, 2026-12-29

- **Comparing whole answers is rare elsewhere,** because the same model on two kinds of card usually writes slightly different numbers ([2501.05374](https://arxiv.org/abs/2501.05374)). Others therefore run a sample again and argue about it afterwards ([VeriLLM](https://arxiv.org/abs/2509.24257)). Integer maths is what lets us compare exactly, and it still has to be shown on the sealed cards (#119).
- **Lengths and pace give answers away.** Microsoft's [Whisper Leak](https://arxiv.org/abs/2511.03675) tells the subject of encrypted answers from the size and timing of what is sent, and random padding helps only a little. Pieces of one size at a steady pace, in fixed numbers, are the stronger choice.
- **Sealed doesn't mean out of reach of whoever holds the machine.** [TEE.fail](https://thehackernews.com/2025/10/new-teefail-side-channel-attack.html) read keys out of Intel's and AMD's sealed machines with physical access and cheap parts, and Nvidia's proof falls with them. A second machine guards the answer's truth and is one more place where a question could leak. So as few machines as possible read each question.

## Where this differs from the ticket

- **No fingerprint with every word.** The ticket has the relay compare the answers piece by piece. A fingerprint that changes with each word shows how many words there are, which the equal pieces are there to hide. The device compares as the words come in. The relay compares once, at the end.
- **No marks when no pair agrees.** The ticket marks all eight machines, though up to four of them can be right. A few bad machines could then push honest ones off the list. A re-test on known questions finds the bad ones without that.
- **A machine is told its partner and the time only when both have written.** If one is replaced, the other signs again with the new partner instead of writing again. Once it has written, it is free for other work and only has to keep three fingerprints.
- **The end of an answer has a piece of its own,** with how it ended and the work fingerprint. The device needs both to work out the receipt. This changes the lock's format, which nothing uses yet.
- **A machine that has nothing new for too long stops sending.** The relay can't tell a slow machine from a thinking one, because their pieces look the same. The device can, but a late mark on a stranger's word could be used against any machine.

The ticket asks whether a person should agree before more machines read their question. They aren't asked: they already locked it for the whole group, and are told it is being checked again.

## What it costs

Measured on an Apple laptop:

| | Time |
|---|---|
| Finding the next question for a machine that is free, 1,000 machines and 4,000 waiting | 0.008 ms, 0.02 ms for the slowest in a hundred |
| The same when all 4,000 name the same 20 machines | 0.7 ms for the slowest in a hundred, 2 ms at worst |
| Checking a machine's signature, two for each answer | 0.8 ms |

A machine that is free only looks at the questions that name it. What is held is capped in bytes: 256 MB is about 4,000 short questions. Past that a new one is refused, so nobody can fill the memory.

## What it leaves to whoever uses it

- Checking that a message really comes from the machine it names, before handing it to the relay.
- Calling `ready` only for a machine that is on the list, has passed its [test](../known/README.md), and holds its models.
- Deciding when a machine is late. Today's 30 seconds to start and 90 to answer are only a start, to be measured per model and card.

## Still to do in #108

- The server's routes and the page, keeping an answer for somebody who closed the page, and a limit on how long a question waits.
- Counting marks and failed [tests](../known/README.md) on Solana (#106). **Three signatures alone must not take a machine off the list.** Two bad machines and a bad asker could sign them without the relay. Somebody has to be able to run the question again before a mark counts for good (#137).
- The same tests on real sealed machines of each kind (#118, #119). The machines' own program is in [packages/model/private-machine](../../model/private-machine/README.md), and runs on ordinary computers so far.
