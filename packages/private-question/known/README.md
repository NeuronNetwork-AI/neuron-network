# Questions with known answers

A sealed machine has to answer a question whose answer is already known before it gets a real one, and again from time to time ([#108](https://github.com/NeuronNetwork-AI/neuron-network/issues/108)). That finds a machine that refuses everything, sends junk or is broken before a person's question reaches it. **Nothing uses this yet:** private questions are off. When a machine is tested, and what happens to one that fails, is decided by [the server](../../../apps/api/private-questions/README.md#what-may-surprise-you).

```ts
const trial = await Trial.of(machine, readKnown(line), approved); // trial.locked goes to the machine
await trial.started(nonce); await trial.read(piece); // each piece it sends
await trial.judge(signed, request); // passed, or not, with the proof if there is one
```

## What a test shows

- **A pass** means the machine opened the question, sent every word of the known answer in order, ended it the same way after the same work, and signed exactly that.
- **A failure with proof** means it signed another answer to this question. The proof holds the question, the known answer and the signature, so anybody can run the public model on the question and see who was right. Nobody has to trust the server that ran the test.
- **A failure without proof** is everything a signature can't show: it refused, sent other words than it signed, or signed badly. The server keeps such a machine out, and this alone must never take it off the list on Solana.

A known answer that is itself wrong would fail every good machine. The proof shows that too.

## What it doesn't show

- **That a machine is right about every question.** One that is wrong now and then passes most tests. The second machine on each question is what catches that.
- **Anything about a machine built to cheat on purpose.** The test looks like any other question from outside. Inside, dishonest software could learn which questions come up often. That a machine runs the approved software is what its hardware has to prove (#112).

## Make them

Write the questions in a text file, one on each line, and let the machine's own program answer them on a computer you trust:

```bash
node packages/private-question/known/make.ts QUESTIONS.txt \
  packages/model/target/release/neuron-private-machine MODEL.nllm --chat FOLDER >> known-questions.jsonl
```

- Each answer takes 10 seconds or more, because the program sends its pieces at the pace it always does.
- Write them the way people ask, and make a few hundred, so that the same one seldom comes back.
- A question keeps the number it was made with, because the work fingerprint covers that number. Only its salt is new in each test, so no two signatures are the same.
- Keep the file private while it is in use.

## Still to do in #108

- Fixing the questions on Solana by their fingerprints before a test, and showing them after it, so that the server can't make up a question later.
- Letting the registry program (#106) check a proof and take the machine off the list.
