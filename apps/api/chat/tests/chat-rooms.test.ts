import test from "node:test";
import assert from "node:assert/strict";
import { ChatRooms } from "../chat-rooms.ts";
import type { Message, Passes, Room } from "../chat-rooms.ts";
import { Chats } from "../chats.ts";
import type { ChatEvent } from "../schemas.ts";
import { eventOf, fakeChain, settle } from "./fake-chain.ts";

const GONE = { code: "gone", status: 404, message: "That conversation has ended." };
const SIGN_IN = { code: "pass", status: 401, message: "Sign in with your wallet again to use this model." };
const NO_CHOICE = { code: "model", status: 400, message: "Choose a model first." };
const NOT_OFFERED = { code: "model", status: 400, message: "That model isn't offered here." };
const NONE_RUNS = { code: "stopped", status: 409, message: "No model is running on the chain right now. Try again later." };
const BIG_STOPPED = { code: "stopped", status: 409, message: "Big has stopped running on the chain. Choose another model." };
const BIG_CHAT_STOPPED = { code: "stopped", status: 409, message: "Big has stopped running on the chain, so this conversation can't go on. Start a new one with another model." };
const BIG_OPENING = { code: "stopped", status: 409, message: "Big is still being opened here. Try again in a minute, or choose another model." };

type Refusal = { code: string; status: number; message: string };

class GateRefusal extends Error {
  constructor({ code, status, message }: Refusal) {
    super(message);
    Object.assign(this, { code, status });
  }
}

function twoModels(live: string[], { holders = false } = {}) {
  const small = fakeChain({ reply: () => "from small" });
  const big = fakeChain({ reply: () => "from big" });
  const room = (id: string, name: string, line: string, chain: ReturnType<typeof fakeChain>, kept: boolean): Room => {
    chain.b.model = { name };
    return { id, name, line, holders: kept, chats: new Chats(chain.b) };
  };
  const liveIds = new Set(live);
  const passes: Passes & { checked: unknown[]; swept: number; checking: Promise<void> | null } = {
    checked: [],
    swept: 0,
    checking: null,
    rule: () => ({}),
    async check(pass) {
      this.checked.push(pass);
      if (this.checking) await this.checking;
      if (pass !== "good") throw new GateRefusal(SIGN_IN);
    },
    sweep() {
      this.swept += 1;
    },
  };
  const rooms = [room("small", "Small", "Quick and short.", small, false), room("big", "Big", "Slower and wiser.", big, holders)];
  const all = new ChatRooms(rooms, { live: () => liveIds, ...(holders ? { passes } : {}) });
  const heardIn = (chat: string) => {
    const heard: ChatEvent[] = [];
    all.watch(chat, (event) => heard.push(event));
    return heard;
  };
  const repliesIn = (chat: string) => eventOf("hello", heardIn(chat)[0]).turns.map(({ reply }) => reply);
  return { all, rooms, liveIds, small, big, passes, heardIn, repliesIn };
}

const send = async (all: ChatRooms, { chat = null, text = "Hi", client = "1.1.1.1", model = null, pass = null }: Partial<Message>) => {
  const sent = await all.send({ chat, text, client, model, pass });
  await settle();
  return sent;
};
const refused = (sending: Promise<unknown>, refusal: Refusal) => assert.rejects(sending, (error) => {
  const { code, status, message } = error as Refusal;
  assert.deepEqual({ code, status, message }, refusal);
  return true;
});

test("a conversation stays with the model it was opened with, whatever a later message names", async () => {
  const { all, small, big, heardIn, repliesIn } = twoModels(["small", "big"]);
  const one = await send(all, { model: "small" });
  const two = await send(all, { model: "big" });

  await send(all, { chat: one.chat, model: "big" });

  assert.deepEqual([repliesIn(one.chat), repliesIn(two.chat)], [["from small", "from small"], ["from big"]]);
  assert.deepEqual([one.chat, two.chat].map((chat) => eventOf("hello", heardIn(chat)[0]).model), [{ name: "Small" }, { name: "Big" }]);
  assert.deepEqual([small.calls.length, big.calls.length], [2, 1]);
});

test("only models on the list and live on the chain are offered, each with its name and line", () => {
  const { all, liveIds } = twoModels(["small", "big", "unlisted"]);
  assert.deepEqual(all.info().models, [{ id: "small", name: "Small", line: "Quick and short." }, { id: "big", name: "Big", line: "Slower and wiser." }]);
  liveIds.delete("big");
  assert.deepEqual(all.info().models.map(({ id }) => id), ["small"]);
});

test("a model that isn't on the list can't be chosen, even when it is live", async () => {
  const { all } = twoModels(["small", "big", "unlisted"]);
  for (const model of ["unlisted", "nonsense", ""]) await refused(send(all, { model }), NOT_OFFERED);
});

test("a model that stopped takes no message, and what was said with it can still be read", async () => {
  const { all, liveIds, repliesIn } = twoModels(["small", "big"]);
  const { chat } = await send(all, { model: "big" });
  liveIds.delete("big");
  await refused(send(all, { model: "big" }), BIG_STOPPED);
  await refused(send(all, { chat }), BIG_CHAT_STOPPED);
  assert.deepEqual(repliesIn(chat), ["from big"]);
});

test("with one model live a message needs no choice, with several it does, and with none it says so", async () => {
  const one = twoModels(["big"]);
  assert.deepEqual(one.repliesIn((await send(one.all, {})).chat), ["from big"]);
  await refused(send(twoModels(["small", "big"]).all, {}), NO_CHOICE);
  await refused(send(twoModels([]).all, {}), NONE_RUNS);
});

test("a conversation that isn't there is gone, whatever model is named", async () => {
  const { all } = twoModels(["small", "big"]);
  for (const chat of ["nope", 7, {}] as string[]) {
    await refused(send(all, { chat, model: "big" }), GONE);
    assert.equal(all.watch(chat, () => {}), null);
  }
});

test("a model still being opened isn't offered or taken, and is once it is open", async () => {
  const { all, rooms, repliesIn } = twoModels(["small", "big"]);
  const [, big] = rooms;
  assert.ok(big);
  const { chats } = big;
  big.chats = null;
  assert.deepEqual(all.info().models.map(({ id }) => id), ["small"]);
  all.sweep();
  await refused(send(all, { model: "big" }), BIG_OPENING);
  assert.deepEqual(repliesIn((await send(all, {})).chat), ["from small"]);
  big.chats = chats;
  assert.deepEqual(repliesIn((await send(all, { model: "big" })).chat), ["from big"]);
});

test("what the page is told adds up every model's conversations, and gives the usual limits before one is open", async () => {
  const { all, rooms } = twoModels(["small", "big"]);
  await send(all, { model: "small" });
  await send(all, { model: "big" });
  await send(all, { model: "big" });
  const { models, ...counts } = all.info();
  assert.deepEqual(counts, { open: 3, waiting: 0, writing: 0, replies: 3, textMax: 500, maxNew: 192 });
  assert.equal(models.length, 2);
  for (const room of rooms) room.chats = null;
  assert.deepEqual(all.info(), { open: 0, waiting: 0, writing: 0, replies: 0, textMax: 500, maxNew: 192, models: [] });
});

test("every message to a model kept for holders needs a good pass, the first and each one after", async () => {
  const { all, big, passes, repliesIn } = twoModels(["small", "big"], { holders: true });
  await refused(send(all, { model: "big" }), SIGN_IN);
  await refused(send(all, { model: "big", pass: "made-up" }), SIGN_IN);
  assert.deepEqual(big.calls, []);
  const { chat } = await send(all, { model: "big", pass: "good" });
  await refused(send(all, { chat }), SIGN_IN);
  await send(all, { chat, pass: "good" });
  assert.deepEqual(repliesIn(chat), ["from big", "from big"]);
  assert.deepEqual(passes.checked, [null, "made-up", "good", null, "good"]);
});

test("a free model asks for no pass, and neither does reading a holders' conversation", async () => {
  const { all, passes, repliesIn } = twoModels(["small", "big"], { holders: true });
  const free = await send(all, { model: "small" });
  const held = await send(all, { model: "big", pass: "good" });
  assert.deepEqual([repliesIn(free.chat), repliesIn(held.chat)], [["from small"], ["from big"]]);
  assert.deepEqual(passes.checked, ["good"]);
});

test("a model or conversation nobody can use is refused before a pass is asked about", async () => {
  const { all, liveIds, passes } = twoModels(["small", "big"], { holders: true });
  const { chat } = await send(all, { model: "big", pass: "good" });
  liveIds.delete("big");
  await refused(send(all, { model: "big", pass: "good" }), BIG_STOPPED);
  await refused(send(all, { chat, pass: "good" }), BIG_CHAT_STOPPED);
  await refused(send(all, { chat: "nope", pass: "good" }), GONE);
  assert.equal(passes.checked.length, 1);
});

test("a model that stops while a pass is checked takes no message", async () => {
  const { all, liveIds, big, passes } = twoModels(["small", "big"], { holders: true });
  let letGo = () => {};
  passes.checking = new Promise<void>((resolve) => { letGo = resolve; });
  const sending = refused(send(all, { model: "big", pass: "good" }), BIG_STOPPED);
  liveIds.delete("big");
  letGo();
  await sending;
  assert.deepEqual(big.calls, []);
});

test("two messages sent at once while a pass is checked: the first is taken, the second waits its turn", async () => {
  const { all, passes } = twoModels(["small", "big"], { holders: true });
  const { chat } = await send(all, { model: "big", pass: "good" });
  let letGo = () => {};
  passes.checking = new Promise<void>((resolve) => { letGo = resolve; });
  const first = all.send({ chat, text: "one", client: "1.1.1.1", model: null, pass: "good" });
  const second = refused(all.send({ chat, text: "two", client: "1.1.1.1", model: null, pass: "good" }), { code: "busy", status: 409, message: "Wait for the answer to your last message." });
  letGo();
  assert.equal((await first).turn, 2);
  await second;
});

test("the page is told which models are kept for holders, and the rule in dollars", () => {
  const { all, passes } = twoModels(["small", "big"], { holders: true });
  assert.deepEqual(all.info().models[1], { id: "big", name: "Big", line: "Slower and wiser.", holders: true });
  passes.rule = () => ({ minUsd: 50, minFrom: "2026-12-22T14:00:00.000Z" });
  assert.deepEqual(all.info().models, [
    { id: "small", name: "Small", line: "Quick and short." },
    { id: "big", name: "Big", line: "Slower and wiser.", holders: true, minUsd: 50, minFrom: "2026-12-22T14:00:00.000Z" },
  ]);
});

test("a sweep reaches every open model and the passes", async () => {
  const { all, rooms, passes } = twoModels(["small", "big"], { holders: true });
  const swept: string[] = [];
  for (const { id, chats } of rooms) {
    assert.ok(chats);
    chats.sweep = () => swept.push(id);
  }
  all.sweep();
  assert.deepEqual([swept, passes.swept], [["small", "big"], 1]);
});

test("a list with a model kept for holders and no way to check who holds is refused", () => {
  const { rooms } = twoModels(["small", "big"], { holders: true });
  assert.throws(() => new ChatRooms(rooms, { live: () => new Set() }), /needs a way to check who holds/);
});

test("a model that becomes gated where nobody can check a pass takes no message", async () => {
  const { rooms, small } = twoModels(["small"]);
  const all = new ChatRooms(rooms, { live: () => new Set(["small"]), gated: () => true });
  await assert.rejects(send(all, { model: "small", pass: "good" }), /needs a way to check who holds/);
  assert.deepEqual(small.calls, []);
});
