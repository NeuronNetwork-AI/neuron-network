import test from "node:test";
import assert from "node:assert/strict";
import { Chats } from "../chats.ts";
import type { ChatEvent } from "../schemas.ts";
import { eventOf, fakeChain, refusalOf, settle, terminal } from "./fake-chain.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const GONE = { code: "gone", status: 404, message: "That conversation has ended." };
const BUSY = { code: "busy", status: 409, message: "Wait for the answer to your last message." };
const FULL = { code: "full", status: 503, message: "Too many people are talking to the model right now. Try again in a minute.", retryIn: 60 };
const MANY = { code: "many", status: 429, message: "You have too many conversations open. Wait for an answer to finish." };
const hourSpent = (most: number, retryIn: number) => ({ code: "rate", status: 429, message: `That's ${most} messages in an hour, the most one reader can send. Try again later.`, retryIn });
const typesOf = (heard: ChatEvent[]) => heard.map(({ type }) => type);

test("a first message opens a conversation, and the next one continues it", async () => {
  const { chats, say, watch } = terminal();

  const first = await say(null, "Hi!");
  const second = await say(first.chat, "  And   you? ");

  assert.match(first.chat, /^[\w-]{16}$/);
  assert.deepEqual([first, second], [{ chat: first.chat, turn: 1, ahead: 0 }, { chat: first.chat, turn: 2, ahead: 0 }]);
  assert.deepEqual(eventOf("hello", watch(first.chat)[0]).turns.map(({ turn, text }) => [turn, text]), [[1, "Hi!"], [2, "And you?"]]);
  assert.deepEqual(chats.info(), { open: 1, waiting: 0, writing: 0, replies: 2, textMax: 500, maxNew: 192 });
});

test("a conversation that isn't there can't be continued or watched", () => {
  const { chats } = terminal();
  for (const id of ["nope", "", 123, false, ["nope"], {}] as string[]) {
    assert.deepEqual(refusalOf(() => chats.send(id, "Hi", "1.1.1.1")), GONE, JSON.stringify(id));
    assert.equal(chats.watch(id, () => assert.fail("nothing to hear")), null);
  }
});

test("a conversation takes one message at a time", async () => {
  const { chats, chain } = terminal({ gated: true });
  const { chat } = chats.send(null, "Hi!", "1.1.1.1");
  assert.deepEqual(refusalOf(() => chats.send(chat, "Again", "1.1.1.1")), BUSY);
  await settle();
  chain.release();
  await settle();
  assert.equal(chats.send(chat, "Again", "1.1.1.1").turn, 2);
});

test("two replies are written at once, and the rest start in the order they came", async () => {
  const { chats, chain, watch } = terminal({ gated: true });
  const sent = ["a", "b", "c", "d", "e"].map((text, i) => chats.send(null, text, `${i}.0.0.0`));
  const [, , third = [], fourth = [], fifth = []] = sent.map(({ chat }) => watch(chat));
  await settle();

  assert.deepEqual(sent.map(({ ahead }) => ahead), [0, 0, 0, 1, 2]);
  assert.deepEqual([third, fourth, fifth].map(([hello]) => eventOf("hello", hello)).map(({ now, waiting }) => [now?.state, now?.ahead, waiting]), [["waiting", 0, 3], ["waiting", 1, 3], ["waiting", 2, 3]]);
  assert.deepEqual([chain.gates.length, chats.info().writing, chats.info().waiting], [2, 2, 3]);

  chain.release();
  await settle();
  assert.deepEqual([typesOf(third), fourth.slice(1), fifth.slice(1)], [["hello", "starting", "start"], [{ type: "waiting", turn: 1, ahead: 0 }], [{ type: "waiting", turn: 1, ahead: 1 }]]);

  chain.release();
  await settle();
  assert.deepEqual([typesOf(fourth), fifth.at(-1)], [["hello", "waiting", "starting", "start"], { type: "waiting", turn: 1, ahead: 0 }]);
});

test("a page hears its next message, and its place in line when it has to wait", async () => {
  const { chats, chain, watch } = terminal({ gated: true });
  const { chat } = chats.send(null, "one", "1.1.1.1");
  await settle();
  chain.release();
  await settle();
  const heard = watch(chat);
  chats.send(null, "two", "2.2.2.2");
  chats.send(null, "three", "3.3.3.3");

  chats.send(chat, "four", "1.1.1.1");

  assert.deepEqual(heard.slice(1), [{ type: "you", turn: 2, text: "four" }, { type: "waiting", turn: 2, ahead: 0 }]);
});

test("twelve messages may wait, and the next is told to come back in a minute", () => {
  const { chats } = terminal({ gated: true });
  for (let i = 0; i < 14; i++) chats.send(null, "Hi", `${i}.0.0.0`);
  assert.equal(chats.info().waiting, 12);
  assert.deepEqual(refusalOf(() => chats.send(null, "Hi", "99.0.0.0")), FULL);
});

test("a reader sends 40 messages an hour, over all their conversations, and others aren't held back", async () => {
  const { chats, clock, say } = terminal();
  const { chat } = await say(null, "0");
  clock.t += MINUTE_MS;
  for (let i = 1; i < 40; i++) await say(chat, String(i));

  assert.deepEqual(refusalOf(() => chats.send(null, "one more", "1.1.1.1")), hourSpent(40, 3540));
  await say(null, "someone else", "2.2.2.2");

  clock.t += HOUR_MS - MINUTE_MS - 1;
  assert.deepEqual(refusalOf(() => chats.send(chat, "too soon", "1.1.1.1")), hourSpent(40, 1));
  clock.t += 1;
  await say(chat, "an hour after the first");
  assert.deepEqual(refusalOf(() => chats.send(chat, "too soon", "1.1.1.1")), hourSpent(40, 60));
});

test("a message that is turned down doesn't count towards the hour", async () => {
  const { chats, say } = terminal({ gated: true }, { perClientHour: 2 });
  const { chat } = await say(null, "Hi");
  for (const [id, text] of [[null, ""], ["nope", "Hi"], [chat, "Hi"]] as const) assert.ok(refusalOf(() => chats.send(id, text, "1.1.1.1")));
  assert.equal(chats.send(null, "Hi", "1.1.1.1").turn, 1);
});

test("the text is checked first, then the conversation, the hour and the line", async () => {
  const { chats } = terminal({ gated: true }, { perClientHour: 1, queueMax: 1 });
  const { chat } = chats.send(null, "one", "1.1.1.1");
  chats.send(null, "two", "2.2.2.2");
  chats.send(null, "three", "3.3.3.3");
  const codeOf = (...sent: Parameters<Chats["send"]>) => refusalOf(() => chats.send(...sent))?.code;
  assert.deepEqual([codeOf("nope", "", "1.1.1.1"), codeOf("nope", "Hi", "1.1.1.1"), codeOf(chat, "Hi", "1.1.1.1"), codeOf(null, "Hi", "1.1.1.1"), codeOf(null, "Hi", "4.4.4.4")], ["text", "gone", "busy", "rate", "full"]);
});

test("a reader's fourth conversation ends the one they left alone longest", async () => {
  const { chats, clock, say, watch } = terminal();
  const opened: string[] = [];
  for (const text of ["a", "b", "c"]) {
    opened.push((await say(null, text)).chat);
    clock.t += 1;
  }
  const [kept, left] = opened;
  assert.ok(kept && left);
  await say(kept, "a again");
  await say(null, "someone else's", "2.2.2.2");
  const [first = [], second = []] = opened.map(watch);

  await say(null, "d");

  assert.deepEqual(second.slice(1), [{ type: "closed", message: "You opened another conversation, so this one ended." }]);
  assert.deepEqual(refusalOf(() => chats.send(left, "hi", "1.1.1.1")), GONE);
  assert.deepEqual([first.length, chats.info().open], [1, 4]);
});

test("a reader who took up others' conversations loses the ones left alone longest, and none is skipped", async () => {
  const { clock, say, watch } = terminal();
  const theirs: { chat: string }[] = [];
  for (const who of ["1.1.1.1", "1.1.1.1", "1.1.1.1", "2.2.2.2"]) {
    clock.t += 1;
    theirs.push(await say(null, "Hi", who));
  }
  const last = theirs.at(-1);
  assert.ok(last);
  await say(last.chat, "More", "1.1.1.1");
  const heard = theirs.map(({ chat }) => watch(chat));

  await say(null, "Hi", "1.1.1.1");

  assert.deepEqual(heard.map((events) => typesOf(events).includes("closed")), [true, true, false, false]);
});

test("no conversation ends when the new message is refused for having too many", async () => {
  const { chats, chain, say, watch } = terminal({ gated: true }, { perClientChats: 1 });
  const answered = async (who: string) => {
    const { chat } = await say(null, "Hi", who);
    chain.release();
    await settle();
    return chat;
  };
  const heard = watch(await answered("1.1.1.1"));
  await say(await answered("2.2.2.2"), "More", "1.1.1.1");

  assert.deepEqual(refusalOf(() => chats.send(null, "Hi", "1.1.1.1")), MANY);

  assert.deepEqual(typesOf(heard), ["hello"]);
  assert.equal(chats.info().open, 2);
});

test("a message refused for want of room doesn't count towards the hour", async () => {
  for (const [limits, refusal] of [[{ perClientChats: 1 }, MANY], [{ maxChats: 1 }, FULL]] as const) {
    const { chats, chain, say } = terminal({ gated: true }, { perClientHour: 2, ...limits });
    const { chat } = await say(null, "Hi");
    assert.deepEqual(refusalOf(() => chats.send(null, "Hi", "1.1.1.1")), refusal);
    chain.release();
    await settle();
    assert.equal(chats.send(chat, "Second", "1.1.1.1").turn, 2);
  }
});

test("a conversation that waits for its answer is never the one that ends", async () => {
  const { chats, chain, clock, watch } = terminal({ gated: true }, { perClientChats: 2 });
  const waiting = chats.send(null, "a", "1.1.1.1");
  clock.t += 1;
  const answered = chats.send(null, "b", "1.1.1.1");
  assert.deepEqual(refusalOf(() => chats.send(null, "c", "1.1.1.1")), MANY);
  await settle();
  const [, letAnswer] = chain.gates;
  assert.ok(letAnswer);
  letAnswer();
  await settle();
  const heard = watch(waiting.chat);

  chats.send(null, "c", "1.1.1.1");

  assert.deepEqual([heard.length, chats.watch(answered.chat, () => {})], [1, null]);
});

test("whoever has a conversation's id may continue it, and it is then one of theirs", async () => {
  const { chats, say } = terminal({}, { perClientChats: 1 });
  const { chat } = await say(null, "mine", "1.1.1.1");
  await say(chat, "from another address", "2.2.2.2");

  await say(null, "a new one", "1.1.1.1");
  assert.notEqual(chats.watch(chat, () => {}), null);
  await say(null, "a new one", "2.2.2.2");
  assert.equal(chats.watch(chat, () => {}), null);
});

test("past 300 conversations the one left alone longest makes room", async () => {
  const { chats, clock, say, watch } = terminal();
  const oldest = await say(null, "Hi", "0");
  for (let i = 1; i < 300; i++) {
    clock.t += 1;
    await say(null, "Hi", String(i));
  }
  const heard = watch(oldest.chat);
  assert.equal(chats.info().open, 300);

  await say(null, "Hi", "300");

  assert.deepEqual(heard.slice(1), [{ type: "closed", message: "This conversation ended to make room for new ones." }]);
  assert.equal(chats.info().open, 300);
});

test("when every conversation waits for an answer, a new reader is asked to come back", () => {
  const { chats } = terminal({ gated: true }, { maxChats: 1 });
  chats.send(null, "Hi", "1.1.1.1");
  assert.deepEqual(refusalOf(() => chats.send(null, "Hi", "2.2.2.2")), FULL);
});

test("a conversation ends after 30 minutes unused, or 3 hours while a page shows it", async () => {
  const { chats, clock, say, watch } = terminal();
  const left = await say(null, "a", "1.1.1.1");
  const shown = await say(null, "b", "2.2.2.2");
  const heard = watch(shown.chat);
  const sweepAfter = (ms: number) => {
    clock.t += ms;
    chats.sweep();
    return chats.info().open;
  };
  assert.equal(sweepAfter(30 * MINUTE_MS), 2);
  assert.equal(sweepAfter(1), 1);
  assert.deepEqual(refusalOf(() => chats.send(left.chat, "hi", "1.1.1.1")), GONE);
  assert.equal(sweepAfter(3 * HOUR_MS - 30 * MINUTE_MS - 1), 1);
  assert.equal(sweepAfter(1), 0);
  assert.deepEqual(heard.slice(1), [{ type: "closed", message: "This conversation ended after a long time without a message." }]);
});

test("a page that leaves no longer keeps a conversation open", async () => {
  const { chats, clock, say } = terminal();
  const { chat } = await say(null, "a");
  const leave = chats.watch(chat, () => {});
  assert.ok(leave);
  leave();
  clock.t += 30 * MINUTE_MS + 1;
  chats.sweep();
  assert.equal(chats.info().open, 0);
});

test("a conversation that waits for its answer isn't swept, and counts as used once it is answered", async () => {
  const { chats, chain, clock, say } = terminal({ gated: true });
  await say(null, "a");
  clock.t += 4 * HOUR_MS;
  chats.sweep();
  assert.equal(chats.info().open, 1);
  chain.release();
  await settle();
  chats.sweep();
  assert.equal(chats.info().open, 1);
});

test("a sweep forgets no message of the last hour", async () => {
  const { chats, clock, say } = terminal({}, { perClientHour: 2 });
  await say(null, "a");
  clock.t += 40 * MINUTE_MS;
  await say(null, "b");
  chats.sweep();
  assert.deepEqual(refusalOf(() => chats.send(null, "c", "1.1.1.1")), hourSpent(2, 1200));
  clock.t += 20 * MINUTE_MS;
  chats.sweep();
  await say(null, "c");
  assert.deepEqual(refusalOf(() => chats.send(null, "d", "1.1.1.1")), hourSpent(2, 2400));
});

test("every page on a conversation hears the same, and one that breaks is dropped alone", async () => {
  const { chats, say, watch } = terminal();
  const { chat } = await say(null, "Hi");
  const before = watch(chat);
  let told = 0;
  chats.watch(chat, () => {
    told += 1;
    if (told === 2) throw new Error("the connection is gone");
  });
  const after = watch(chat);

  await say(chat, "More");

  assert.equal(told, 2);
  assert.ok(before.length > 5);
  assert.deepEqual(after, before);
});

test("there must be more sessions than replies written at once, so one is always free", () => {
  assert.throws(() => new Chats(fakeChain().b, { limits: { slots: 2, running: 2 } }), /more sessions than replies/);
});
