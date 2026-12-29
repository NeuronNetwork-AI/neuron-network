# Private questions

Passes locked questions to sealed machines and their locked answers back, and can read neither ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). **It is off, and no page uses it.** It opens only when `PRIVATE_MACHINES` lists the machines, and no real person's question may go through it before the conditions in [the lock's README](../../../packages/private-question/README.md#what-was-decided-2026-12-29) are met.

Which machine answers what, and what happens when two answers differ, is decided by the [relay](../../../packages/private-question/pair/README.md). This folder carries its orders out. The asker's side is in [ask/](../../../packages/private-question/ask/README.md).

| Address | For |
|---|---|
| `/feed/private/way-in` | The key requests are locked with before they go through a [forwarder](../../../packages/private-question/ways/README.md) |
| `/feed/private/forwarded` | An ask, a read or a stop, locked, from a forwarder. The answer goes back locked |
| `/feed/private/till` | The key tokens are signed with today |
| `/feed/private/tokens` | Signs five [tokens](../../../packages/private-question/tokens/README.md) blind |
| `/feed/private/ask` | Leaves a locked question, with a key the asker's device made up. Costs one token |
| `/feed/private/read` | What has come in for that key since the last read |
| `/feed/private/stop` | Stops the question and forgets it |
| `/feed/private/machine/join` | A machine says it is here, and gets a pass |
| `/feed/private/machine/turn` | What the machine did, answered with what to do next |

## What it sees and keeps

- That a question arrived, for which group of machines, which two answered, and the locked bytes in their fixed sizes. Never a word, a wallet or an account.
- Everything is in memory. A finished answer is kept for an hour, and so is a question nobody comes back for. A restart forgets both, and the device asks again.
- The one thing written to disk is `private-marks.jsonl`: the three signatures that prove a machine wrong. They hold salted fingerprints, not words.
- The log and `/health` say how many machines are here, never how many questions there are.

## What may surprise you

- **Reads and turns wait.** When there is nothing new, the answer comes after up to 20 seconds. That is what lets a page or a machine hear at once without asking all the time.
- **A turn sent again gets the same answer.** So a machine whose connection broke sends its last turn again, and nothing is lost or counted twice.
- **A machine proves who it is by signing the site's address and the time.** `SITE_URL` has to be the address machines are told to join. A signature works once, for one site, within a minute.
- **A machine is late** when it hasn't started within 30 seconds, sends no piece for 10, doesn't sign within 10, sends something it wasn't asked for, or more than 16 MB for one question. Another takes its place, and it can join again after a minute.
- **A machine that can't open a question isn't late.** The fault may be the asker's, so another takes its place and it gets the next question at once. However many it refuses, it isn't put out for it: any rule that counts refusals could be used by somebody who locks junk to empty the whole pool. So a broken or hostile machine that refuses everything stays until the test with known questions exists (#108). It costs a little time, and an answer only when two such machines get the same question.
- **A question has a new name each time it is asked.** So what a machine still sends for a stopped answer isn't taken for the next one, even when the same locked question comes back.
- **A machine whose answer differed from its partner's gets no more questions** until the server starts again. The test that would let it back in isn't built.
- **Everybody who comes through one forwarder has one address here.** So asking costs a token and none of the calls an address is allowed. Getting tokens is what the address limits.
- **Nothing an asker does uses up the calls the rest of the site shares.** Getting tokens, checking them and opening forwarded requests have limits of their own. Each address gets five tokens twice in 10 seconds, and everybody together a hundred times. In 10 seconds 1,500 locks and tokens are checked, half of them at most for one address, and that takes about a third of the processor. Past that private questions slow down, and the rest of the site doesn't. One question being read takes one check a second, so that is about 150 people reading at once.
- **A wrong key costs nothing.** It is 32 random bytes, so nobody guesses one, and looking it up is as cheap as refusing. A price on it would let one visitor use up what a whole address is allowed.

## Run a machine

```bash
cargo build --release --manifest-path packages/model/Cargo.toml -p neuron-private-machine
node packages/private-question/machine-link/run.ts https://your-site \
  packages/model/target/release/neuron-private-machine MODEL.nllm --chat FOLDER
```

It prints the machine's key and joins, or tries again every 10 seconds until it is listed. The keys are new at every start, so the list in `PRIVATE_MACHINES` only suits a trial. Real machines will be read from the list on Solana (#113).

## Still to do

- Paying for the tokens (#132). Until then only the limit by address on getting them stops one visitor from filling the line.
- Choosing two independent forwarders. The way in for them is here, but until a page uses it, this server sees the asker's address as it does for every request.
- Reading the approved machines from Solana (#113), and the test for a machine that was wrong (#108).

## Must not

- Say a question's number, key or size in a log.
- Decide which machine is right. The signatures do.
