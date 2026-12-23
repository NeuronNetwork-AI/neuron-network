"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { settle, terminal } = require("./fake-chain.ts");

const usedBy = (chain) => chain.calls.map(([call, session]) => [call, session]);

test("the next message is appended to the same session, so only the new words are computed", async () => {
  const { chain, say } = terminal();
  const { chat } = await say(null, "Hi!");
  await say(chat, "And you?");
  assert.deepEqual(chain.calls, [["start", 0, "<S><U>Hi!<A>"], ["append", 0, "<U>And you?<A>"]]);
});

test("a conversation whose session another reader took starts over with its history", async () => {
  const { chain, clock, say } = terminal();
  const { chat } = await say(null, "I am A");
  for (const who of ["B", "C", "D"]) {
    clock.t += 1;
    await say(null, `I am ${who}`, who);
  }
  assert.deepEqual(usedBy(chain), [["start", 0], ["start", 1], ["start", 2], ["start", 0]]);
  await say(chat, "Still me");
  assert.deepEqual(chain.calls.at(-1), ["start", 1, "<S><U>I am A<A>Hello there.<U>Still me<A>"]);
});

test("a session nobody holds is taken before anyone's, and one already made before a new one", async () => {
  const { chats, chain, clock, say } = terminal();
  await say(null, "a", "A");
  await say(null, "b", "B");
  clock.t += 31 * 60_000;
  await say(null, "c", "C");
  assert.deepEqual(usedBy(chain).at(-1), ["start", 2]);
  chats.sweep();
  await say(null, "d", "D");
  assert.deepEqual(usedBy(chain).at(-1), ["start", 0]);
  await say(null, "e", "E");
  assert.deepEqual(usedBy(chain).at(-1), ["start", 1]);

  const fresh = terminal();
  await fresh.say(null, "a", "A");
  fresh.clock.t += 31 * 60_000;
  fresh.chats.sweep();
  await fresh.say(null, "b", "B");
  assert.deepEqual(usedBy(fresh.chain), [["start", 0], ["start", 0]]);
});

test("a session is kept for a reader who waits in line, unless there is no other", async () => {
  const { chats, chain, clock, say } = terminal({}, { slots: 3, running: 1 });
  const { chat } = await say(null, "a", "A");
  for (const who of ["B", "C"]) {
    clock.t += 1;
    await say(null, who, who);
  }
  chats.send(null, "d", "D");
  chats.send(chat, "a again", "A");
  await settle();
  assert.deepEqual(chain.calls.slice(3), [["start", 1, "<S><U>d<A>"], ["append", 0, "<U>a again<A>"]]);
});

test("a full session starts over with the latest turns that fit, and the page is told how many", async () => {
  const roomForTwoTurns = 3 + 22 + 22 + 22 - 1;
  const { chain, say, watch } = terminal({ maxSeq: roomForTwoTurns }, { maxNew: 12 });
  const { chat } = await say(null, "msg1");
  await say(chat, "msg2");
  const heard = watch(chat);
  await say(chat, "msg3");
  assert.deepEqual(chain.calls.at(-1), ["start", 0, "<S><U>msg2<A>Hello there.<U>msg3<A>"]);
  const { kept, of } = heard.find(({ type }) => type === "start");
  assert.deepEqual([kept, of], [1, 2]);
});

test("a session is filled to its last position before it starts over", async () => {
  const exactly = 3 + 22 + 22;
  const { chain, say } = terminal({ maxSeq: exactly }, { maxNew: 12 });
  const { chat } = await say(null, "msg1");
  await say(chat, "msg2");
  assert.deepEqual(usedBy(chain), [["start", 0], ["append", 0]]);
});

test("a conversation remembers its latest 40 turns", async () => {
  const { chain, say, watch } = terminal({ maxSeq: 100_000 }, { perClientHour: 100 });
  const { chat } = await say(null, "msg1");
  for (let i = 2; i <= 42; i++) await say(chat, `msg${i}`);
  assert.deepEqual(watch(chat)[0].turns.map(({ turn }) => turn), Array.from({ length: 40 }, (_, i) => i + 3));
  chain.state.genesis = "g2";
  await say(chat, "msg43");
  assert.match(chain.calls.at(-1)[2], /^<S><U>msg3<A>/);
});

test("after the chain starts again, the next message starts a session with the history", async () => {
  const { chain, say } = terminal();
  const { chat } = await say(null, "Hi!");
  chain.state.genesis = "g2";
  await say(chat, "Back");
  assert.deepEqual(chain.calls[1], ["start", 0, "<S><U>Hi!<A>Hello there.<U>Back<A>"]);
});

test("a session that fails three times running is replaced, and an answer in between starts the count again", async () => {
  const { chain, say } = terminal({}, { slots: 2, running: 1 });
  const { chat } = await say(null, "Hi!");
  const fail = async (times) => {
    chain.state.fail = times;
    for (let i = 0; i < times; i++) await say(chat, "again");
  };
  const forgotten = () => chain.calls.filter(([call]) => call === "forget");
  await fail(2);
  await say(chat, "fine");
  await fail(2);
  assert.deepEqual(forgotten(), []);
  await say(chat, "fine");
  await fail(3);
  assert.deepEqual(forgotten(), [["forget", 0]]);
  await say(chat, "fine");
  assert.deepEqual(usedBy(chain).at(-1), ["start", 1]);
});

test("a session that can't be let go ends no more than its reply", async () => {
  const { chats, chain, logged, say, watch } = terminal({}, { slots: 2, running: 1 });
  chain.b.forget = () => { throw new Error("not written"); };
  chain.state.fail = 3;
  const { chat } = await say(null, "Hi!");
  const heard = watch(chat);
  for (let i = 0; i < 2; i++) await say(chat, "again");

  assert.equal(heard.at(-1).type, "error");
  assert.deepEqual(logged.slice(-2), ["chats: a reply failed: the node went away", "chats: a session that fails couldn't be let go: not written"]);
  assert.equal(chats.info().writing, 0);
  await say(chat, "fine");
  assert.equal(heard.at(-1).type, "end");
});

test("replies written at once each have a session of their own", async () => {
  const { chats, chain } = terminal({ gated: true });
  for (const who of ["A", "B", "C"]) chats.send(null, who, who);
  await settle();
  chain.release();
  await settle();
  assert.deepEqual(usedBy(chain), [["start", 0], ["start", 1], ["start", 2]]);
});
