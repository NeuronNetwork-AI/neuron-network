import test from "node:test";
import assert from "node:assert/strict";
import { eventOf, eventsOf, settle, terminal } from "./fake-chain.ts";
import type { FakeOptions, Limits, Written } from "./fake-chain.ts";

const FAILED = "The chain didn't finish this reply. Send your message again.";
const SPLIT = Buffer.from("é🌊");
const wrote = (tokens: Iterable<number>, more: Partial<Written> = {}): Written => ({ tokens: [...tokens], done: 1, sent: 9, slots: [10, 20], ms: 1500, ...more });

async function secondReply(options?: FakeOptions, limits?: Limits, prepare: (given: ReturnType<typeof terminal>) => void = () => {}) {
  const given = terminal(options, limits);
  const { chat } = await given.say(null, "Hi");
  const heard = given.watch(chat);
  prepare(given);
  await given.say(chat, "More");
  return { ...given, chat, heard: heard.slice(1) };
}

for (const lane of [false, true]) {
  test(`a page hears a reply from its start to its end, ${lane ? "with the block it is in on the model lane" : "with its transactions off the model lane"}`, async () => {
    const given = terminal({ reply: () => "Yo" });
    given.chain.b.lane = lane;
    const { chat } = await given.say(null, "Hi");
    const heard = given.watch(chat);
    await given.say(chat, "More");

    const stats = { tokens: 2, steps: 14, slots: [10, 20], ms: 1500, ended: "ended", session: "S0", promptTx: "append", ...(lane ? { answerSlot: 20 } : {}) };
    const work = { type: "work", turn: 2, sent: 1, writing: true, ...(lane ? { lane } : {}) };
    assert.deepEqual(heard.slice(1).map((event) => JSON.parse(JSON.stringify(event))), [
      { type: "you", turn: 2, text: "More" },
      { type: "starting", turn: 2 },
      { type: "start", turn: 2, session: "S0", promptTx: "append", kept: null, of: null },
      { type: "text", turn: 2, text: "Y" },
      work,
      { type: "text", turn: 2, text: "o" },
      { type: "end", turn: 2, reply: "Yo", ...stats },
    ]);
    const [hello] = given.watch(chat);
    assert.deepEqual(eventOf("hello", hello).turns[1], { turn: 2, text: "More", reply: "Yo", ...stats });
  });
}

test("a page that opens a conversation late gets all of it so far, then only what follows", async () => {
  let goOn = () => {};
  const { chats, watch, say } = terminal({
    run: async (_session, { onTokens, onProgress }) => {
      onProgress({ sent: 3, writing: false });
      onTokens([72]);
      await new Promise<void>((resolve) => { goOn = resolve; });
      onTokens([105]);
      return wrote([72, 105]);
    },
  });
  const { chat } = await say(null, "Hello");

  const heard = watch(chat);
  goOn();
  await settle();

  assert.deepEqual(heard[0], {
    type: "hello",
    chat,
    model: { name: "test-model" },
    textMax: 500,
    turns: [],
    now: { turn: 1, text: "Hello", state: "writing", ahead: 0, reply: "H", session: "S0", promptTx: "create", sent: 3 },
    waiting: 0,
  });
  assert.deepEqual(heard.slice(1).map((event) => [event.type, "text" in event ? event.text : undefined]), [["text", "i"], ["end", undefined]]);
  assert.equal(chats.info().replies, 1);
});

test("a page is told how a message stands: waiting, starting, reading, then writing", async () => {
  const steps: (() => void)[] = [];
  const pause = () => new Promise<void>((resolve) => steps.push(resolve));
  const { chain, watch, say } = terminal({
    run: async (_session, { onProgress }) => {
      await pause();
      onProgress({ sent: 1, writing: true });
      await pause();
      return wrote([]);
    },
  });
  const { turnIds } = chain.b;
  chain.b.turnIds = async (text) => {
    await pause();
    return turnIds(text);
  };
  const { chat } = await say(null, "Hello");
  const states: unknown[] = [];
  for (let i = 0; i < 3; i++) {
    states.push(eventOf("hello", watch(chat)[0]).now?.state);
    steps.shift()?.();
    await settle();
  }
  assert.deepEqual([states, eventOf("hello", watch(chat)[0]).now], [["starting", "reading", "writing"], null]);
});

test("a page hears of the work at most once a second", async () => {
  const { heard } = await secondReply({}, {}, ({ chain, clock }) => {
    chain.b.run = async (_slot, { onProgress }) => {
      for (const [after, sent] of [[0, 1], [999, 2], [1, 3], [500, 4], [500, 5]] as const) {
        clock.t += after;
        onProgress({ sent, writing: false });
      }
      return { ...wrote([]), nTokens: 30 };
    };
  });
  assert.deepEqual(eventsOf("work", heard).map(({ sent }) => sent), [1, 3, 5]);
});

test("a character split over word pieces arrives whole, and one cut off at the end is marked", async () => {
  const pieces: FakeOptions["run"] = async (_session, { onTokens }) => {
    for (const byte of SPLIT) onTokens([byte]);
    onTokens([0xf0, 0x9f]);
    return wrote([...SPLIT, 0xf0, 0x9f]);
  };
  const { heard } = await secondReply({ run: pieces });
  assert.deepEqual(eventsOf("text", heard).map(({ text }) => text), ["é", "🌊", "\ufffd"]);
  assert.equal(eventOf("end", heard.at(-1)).reply, "é🌊\ufffd");
});

test("a reply says what it ended on", async () => {
  for (const [done, ended] of [[1, "ended"], [2, "full"], [3, "limit"], [0, "ended"], [9, "ended"]] as const) {
    const { heard } = await secondReply({ run: async () => wrote([72], { done }) });
    assert.equal(eventOf("end", heard.at(-1)).ended, ended);
  }
});

test("a reply the chain doesn't finish is told to the page, logged without a word of it, and forgotten", async () => {
  const { heard, logged, chats, chain, chat, say, watch } = await secondReply({}, {}, ({ chain }) => { chain.state.fail = 1; });
  assert.deepEqual(heard.at(-1), { type: "error", turn: 2, message: FAILED });
  assert.deepEqual(logged, ["chats: a reply failed: the node went away"]);
  assert.deepEqual(chats.info(), { open: 1, waiting: 0, writing: 0, replies: 1, textMax: 500, maxNew: 192 });

  assert.equal((await say(chat, "Once more")).turn, 3);
  assert.deepEqual(chain.calls.at(-1), ["start", 0, "<S><U>Hi<A>Hello there.<U>Once more<A>"]);
  assert.deepEqual(eventOf("hello", watch(chat)[0]).turns.map(({ turn }) => turn), [1, 3]);
});

test("a failed reply lets the next in line start", async () => {
  const { chats, chain, watch } = terminal({ gated: true }, { slots: 2, running: 1 });
  chats.send(null, "one", "1.1.1.1");
  const heard = watch(chats.send(null, "two", "2.2.2.2").chat);
  await settle();
  chain.state.fail = 1;
  chain.release();
  await settle();
  chain.release();
  await settle();
  assert.equal(heard.at(-1)?.type, "end");
});

test("a message the tokenizer fails on is told to the page, and costs no session its place", async () => {
  const { heard, chain, chat, say } = await secondReply({}, {}, ({ chain }) => {
    const { turnIds } = chain.b;
    chain.b.turnIds = async () => {
      chain.b.turnIds = turnIds;
      throw new Error("the tokenizer exited (1)");
    };
  });
  assert.deepEqual(heard.at(-1), { type: "error", turn: 2, message: FAILED });
  await say(chat, "Again");
  assert.deepEqual(chain.calls.at(-1), ["append", 0, "<U>Again<A>"]);
});

test("a message too long for the model says so, isn't logged, and nothing reaches the chain", async () => {
  const { chats, chain, logged, watch } = terminal({ maxSeq: 40 }, { maxNew: 12 });
  const heard = watch(chats.send(null, "x".repeat(30), "1.1.1.1").chat);
  await settle();
  assert.deepEqual(heard.at(-1), { type: "error", turn: 1, message: "That message is too long for the model to answer." });
  assert.deepEqual([chain.calls, logged], [[], []]);
});
