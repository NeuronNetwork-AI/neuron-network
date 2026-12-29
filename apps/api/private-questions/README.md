# Private questions

Passes locked questions to sealed machines and their locked answers back, and can read neither ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). **It is off, and [its page](../../web/README.md#private-questions) is closed.** It opens only when `PRIVATE_QUESTIONS` names a [folder](#open-it) that lists the machines, and no real person's question may go through it before the conditions in [the lock's README](../../../packages/private-question/README.md#what-was-decided-2026-12-29) are met.

Which machine answers what, and what happens when two answers differ, is decided by the [relay](../../../packages/private-question/pair/README.md). This folder carries its orders out. The asker's side is in [ask/](../../../packages/private-question/ask/README.md).

| Address | For |
|---|---|
| `/feed/private/way-in` | The key requests are locked with before they go through a [forwarder](../../../packages/private-question/ways/README.md) |
| `/feed/private/forwarded` | An ask, new locks, a read or a stop, locked, from a forwarder. The answer goes back locked |
| `/feed/private/till` | The key tokens are signed with today |
| `/feed/private/tokens` | Signs five [tokens](../../../packages/private-question/tokens/README.md) blind |
| `/feed/private/ask` | Leaves a locked question, with a key the asker's device made up. Costs 1, 2, 3 or 5 tokens, [by its size](../../../packages/private-question/tokens/README.md) |
| `/feed/private/lock-again` | The same waiting question under new locks, in the place it had. Only while no machine has begun, at the size it had, and without a token |
| `/feed/private/read` | What has come in for that key since the last read |
| `/feed/private/stop` | Stops the question and forgets it |
| `/feed/private/machine/join` | A machine says it is here, and gets a pass |
| `/feed/private/machine/turn` | What the machine did, answered with what to do next |

## What it sees and keeps

- That a question arrived, for which group of machines, which two answered, and the locked bytes in their fixed sizes. Never a word, a wallet or an account.
- Everything is in memory. A finished answer is kept for a day, and so is a question nobody comes back for, so somebody can close the page and fetch the answer later. When memory runs out, the oldest finished answers go first. A restart forgets both, and the device asks again.
- The one thing written to disk is `marks.jsonl`: the three signatures that prove a machine wrong about somebody's question, which hold salted fingerprints and not words, and each failed test, which holds the test's own question and answer so that anybody can run it again.
- The log and `/health` say how many machines are here, never how many questions there are.

## What may surprise you

- **Reads and turns wait.** When there is nothing new, the answer comes after up to 20 seconds. That is what lets a page or a machine hear at once without asking all the time.
- **A turn sent again gets the same answer.** So a machine whose connection broke sends its last turn again, and nothing is lost or counted twice.
- **A machine proves who it is by signing the site's address and the time.** `SITE_URL` has to be the address machines are told to join. A signature works once, for one site, within a minute.
- **A machine is late** when it hasn't started within 30 seconds, sends no piece for 10, doesn't sign within 10, sends something it wasn't asked for, or more than 16 MB for one question. Another takes its place, and it can join again after a minute.
- **A machine that can't open a question isn't late.** The fault may be the asker's, so another takes its place and it is free again at once. It is tested first, unless it passed a test in the last 10 minutes. So somebody who locks junk can't put a good machine out, and costs it at most one test in 10 minutes.
- **A question has a new name each time it is asked.** So what a machine still sends for a stopped answer isn't taken for the next one, even when the same locked question comes back.
- **Every machine is tested with [questions whose answers are known](../../../packages/private-question/known/README.md).** One before its first question each time it joins, and one at a random moment 10 to 110 minutes after the last. After its answer differed from its partner's, or after it failed, it needs three right ones in a row. A test looks like any other question: it is locked for a group and signed for a pair. A machine that fails is out for an hour.
- **A test takes a machine about 10 seconds,** because pieces leave at their usual pace. Making one takes this server 26 ms of one processor core, so 1,000 machines tested each hour use less than 1% of it. They are made one at a time, so many machines joining at once don't hold up the rest of the site for long.
- **Everybody who comes through one forwarder has one address here.** So asking costs tokens and none of the calls an address is allowed. Getting tokens is what the address limits.
- **Nothing an asker does uses up the calls the rest of the site shares.** Getting tokens, checking them and opening forwarded requests have limits of their own. Each address gets five tokens twice in 10 seconds, and everybody together a hundred times. In 10 seconds 1,500 locks and tokens are checked, half of them at most for one address, and that takes about a third of the processor. Past that private questions slow down, and the rest of the site doesn't. One question being read takes one check a second, so that is about 150 people reading at once.
- **A wrong key costs nothing.** It is 32 random bytes, so nobody guesses one, and looking it up is as cheap as refusing. A price on it would let one visitor use up what a whole address is allowed.

## Open it

`PRIVATE_QUESTIONS` names a folder with two files. The server doesn't start if one of them can't be used, and says which line.

| File | What it lists |
|---|---|
| `machines.jsonl` | One line for each machine, as it prints it when it starts: its name, its lock key and its model. At least eight for each model |
| `known-questions.jsonl` | Questions with known answers, one on each line, at least one for each model. [How to make them](../../../packages/private-question/known/README.md#make-them) |

`marks.jsonl` is written next to them. Never publish `known-questions.jsonl` while it is in use.

## Run a machine

```bash
cargo build --release --manifest-path packages/model/Cargo.toml -p neuron-private-machine
node packages/private-question/machine-link/run.ts https://your-site \
  packages/model/target/release/neuron-private-machine MODEL.nllm --chat FOLDER
```

It prints its line for `machines.jsonl` and joins, or tries again every 10 seconds until it is listed. The keys are new at every start, so such a list only suits a trial. Real machines will be read from the list on Solana (#113).

## Still to do

- Paying for the tokens (#132). Until then only the limit by address on getting them stops one visitor from filling the line.
- Choosing two independent forwarders. The way in for them is here, but until the page uses it, this server sees the asker's address as it does for every request.
- Reading the approved machines from Solana (#113), and writing the marks there (#108).

## Must not

- Say a question's number, key or size in a log.
- Decide which machine is right. The signatures do.
