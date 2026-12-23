import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import type { PublicKey } from "@solana/web3.js";
import type { Llm } from "../chain-sessions.ts";
import type { ChatRooms, Passes } from "../chat-rooms.ts";
import { openRooms } from "../index.ts";
import type { ListedModel } from "../model-list.ts";
import type { ChatEvent } from "../schemas.ts";
import { eventOf, modelAtAddress, modelInfo, newPayer, settle } from "./fake-chain.ts";

const key = () => Keypair.generate().publicKey;
const BYTES = Array.from({ length: 256 }, (_, i): [number] => [i]);
const HOLDS_NOTHING_BACK = { passes: null, gated: () => false };

type Kind = Parameters<typeof openRooms>[0]["Session"];
type Made = Awaited<ReturnType<Kind["create"]>>;
type Seen = { read: [string, object][]; made: { llm: Llm; address: PublicKey; prompt: string }[]; logged: string[]; closed: string[]; encoders: string[] };
type World = { live: Set<string>; asked: number; down: string | null; vocab: number[][]; unreadable: string | null; unmade: string | null; reading: Promise<void> | null; answering?: Promise<void> | null };

function setup(t: TestContext, { added = [], onLane = true, live = [] }: { added?: ListedModel[]; onLane?: boolean; live?: string[] } = {}) {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.parse("2026-12-22T12:00:00.000Z") });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-chat-rooms-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const seen: Seen = { read: [], made: [], logged: [], closed: [], encoders: [] };
  const world: World = { live: new Set(live), asked: 0, down: null, vocab: BYTES, unreadable: null, unmade: null, reading: null };
  const readers = newPayer();
  const first = key();
  const chain = { node: { genesis: { genesis_blockhash: "g" } }, llm: newPayer(), model: { program: key(), address: first } };
  world.live.add(first.toBase58());
  const info = (model: string) => {
    const file = { name: model, vocab: world.vocab, max_seq: 1024, bos: 1, parts: [1], kv_parts: [] };
    return modelInfo(file);
  };
  const encoder = (model: string) => ({ encode: async (text: string) => [...Buffer.from(text)], close: () => seen.closed.push(model) });
  const Session: Kind = {
    create: async (llm, model, { prompt }) => {
      if (world.unmade) throw new Error(world.unmade);
      seen.made.push({ llm, address: model.address, prompt: Buffer.from(prompt).toString() });
      return { session: key(), lastTx: "tx", run: async ({ onTokens }) => { onTokens([72, 105]); return { tokens: [72, 105], nTokens: prompt.length + 2, done: 1, sent: 1, slots: [1, 2], ms: 5 }; } } as Made;
    },
    attach: async () => { throw new Error("nothing was kept"); },
  };
  const list = [{ id: "own", model: "first", name: "Own", line: "The chain's own.", address: null }, ...added];
  const open = () => openRooms({
    list,
    chain: () => chain,
    llm: () => readers,
    Session,
    modelAt: async (_info, _program, address) => modelAtAddress({ address }),
    chatInfo: (model, opts) => { seen.read.push([model, opts]); return info(model); },
    chatInfoLater: async (model, opts) => {
      seen.read.push([model, opts]);
      if (world.reading) await world.reading;
      if (world.unreadable) throw new Error(world.unreadable);
      return info(model);
    },
    encoderOf: (model) => { seen.encoders.push(model); return encoder(model); },
    encoders: new Map([["first", encoder("first")]]),
    sessionsFile: path.join(dir, "sessions.json"),
    nodeCopy: (address) => `/node/data/models/${address}.nllm`,
    liveAddresses: onLane ? async () => {
      world.asked += 1;
      if (world.down) throw new Error(world.down);
      const live = new Set(world.live);
      if (world.answering) await world.answering;
      return live;
    } : null,
    log: (m) => seen.logged.push(m),
  });
  const after = async (ms: number) => {
    t.mock.timers.tick(ms);
    await settle();
  };
  return { open, seen, world, readers, first, dir, after };
}

const addedModel = (extra: Partial<Omit<ListedModel, "address">> = {}) => ({ id: "big", model: "qwen", name: "Big", line: "Wiser.", address: key().toBase58(), ...extra });
const offered = (chats: ChatRooms) => chats.offered().map((m) => m.id);
const said = async (chats: ChatRooms, model: string | null) => {
  const { chat } = await chats.send({ chat: null, text: "Hello", client: "1.1.1.1", model, pass: null });
  await settle();
  const heard: ChatEvent[] = [];
  chats.watch(chat, (ev) => heard.push(ev));
  const hello = eventOf("hello", heard.at(-1));
  return { by: hello.model.name, replies: hello.turns.map((turn) => turn.reply) };
};

test("the chain's own model is open from the start, and answers under the readers' key", async (t) => {
  const { open, seen, readers, first, dir } = setup(t);
  const chats = await (await open()).start(HOLDS_NOTHING_BACK);
  assert.deepEqual(offered(chats), ["own"]);
  assert.deepEqual(await said(chats, "own"), { by: "Own", replies: ["Hi"] });
  assert.deepEqual([seen.made[0]?.llm, seen.made[0]?.address], [readers, first]);
  assert.deepEqual([seen.read, seen.encoders], [[["first", { maxSeq: 1024 }]], []]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "sessions.json"), "utf8")).sessions.length, 1);
  assert.deepEqual(seen.logged, [`readers' terminals are open with 1 model (own): 3 sessions each of 1024 positions, 2 replies at a time; their addresses kept beside ${path.join(dir, "sessions.json")}`]);
});

test("a model added to the lane is opened from the node's copy once it's live, with its own address, words and sessions", async (t) => {
  const big = addedModel({ system: "Be brief." });
  const { open, seen, world, dir, after } = setup(t, { added: [big] });
  const chats = await (await open()).start(HOLDS_NOTHING_BACK);
  await settle();
  assert.deepEqual([offered(chats), seen.read.length], [["own"], 1]);

  world.live.add(big.address);
  await after(9_999);
  assert.deepEqual(offered(chats), ["own"]);
  await after(1);
  assert.deepEqual(offered(chats), ["own", "big"]);
  assert.deepEqual(seen.read[1], ["qwen", { maxSeq: 1024, blob: `/node/data/models/${big.address}.nllm` }]);
  assert.equal(seen.logged.at(-1), `big (${big.address}) is open on readers' terminals`);

  assert.equal((await said(chats, "big")).by, "Big");
  assert.equal(seen.made[0]?.address.toBase58(), big.address);
  assert.match(seen.made[0]?.prompt ?? "", /system\nBe brief\./);
  assert.ok(fs.existsSync(path.join(dir, "sessions-big.json")));
});

test("a model that can't be opened is tried again after five minutes", async (t) => {
  const big = addedModel();
  const { open, seen, world, after } = setup(t, { added: [big], live: [big.address] });
  world.unreadable = "no such file";
  const chats = await (await open()).start(HOLDS_NOTHING_BACK);
  await settle();
  assert.equal(seen.logged.at(-1), "big can't be opened on readers' terminals yet: no such file");
  world.unreadable = null;
  for (let s = 10; s < 300; s += 10) await after(10_000);
  assert.deepEqual([offered(chats), seen.read.length], [["own"], 2]);
  await after(10_000);
  assert.deepEqual([offered(chats), seen.read.length], [["own", "big"], 3]);
});

test("a model whose tokenizer is another model's isn't opened, and the tokenizer is closed", async (t) => {
  const big = addedModel();
  const { open, seen, world } = setup(t, { added: [big], live: [big.address] });
  const rooms = await open();
  world.vocab = BYTES.map(([b]) => [b + 1]);
  const chats = await rooms.start(HOLDS_NOTHING_BACK);
  await settle();
  assert.deepEqual(offered(chats), ["own"]);
  assert.equal(seen.logged.at(-1), `big can't be opened on readers' terminals yet: the tokenizer named qwen isn't the one of the model at ${big.address}`);
  assert.deepEqual(seen.closed, ["qwen"]);
});

test("a model that leaves the chain is no longer offered, and a node that can't say changes nothing", async (t) => {
  const big = addedModel();
  const { open, seen, world, after } = setup(t, { added: [big], live: [big.address] });
  const chats = await (await open()).start(HOLDS_NOTHING_BACK);
  await settle();
  world.down = "no answer";
  world.live.delete(big.address);
  await after(10_000);
  assert.deepEqual(offered(chats), ["own", "big"]);
  assert.equal(seen.logged.at(-1), "couldn't ask which models are live: no answer");
  world.down = null;
  await after(10_000);
  assert.deepEqual(offered(chats), ["own"]);
});

test("an answer about live models that comes late never replaces a newer one", async (t) => {
  const big = addedModel();
  const { open, world, after } = setup(t, { added: [big] });
  const chats = await (await open()).start(HOLDS_NOTHING_BACK);
  let answer = () => {};
  world.answering = new Promise<void>((resolve) => { answer = resolve; });
  await after(10_000);
  world.answering = null;
  world.live.add(big.address);
  await after(10_000);
  assert.deepEqual(offered(chats), ["own", "big"]);
  answer();
  await settle();
  assert.deepEqual(offered(chats), ["own", "big"]);
});

test("off the lane a model with an address is named and never opened", async (t) => {
  const big = addedModel();
  const { open, seen, world, after } = setup(t, { added: [big], onLane: false });
  const rooms = await open();
  assert.deepEqual(seen.logged, ["big has an address, which only a model added to the model lane has: it isn't offered on this chain"]);
  const chats = await rooms.start(HOLDS_NOTHING_BACK);
  await after(10_000);
  assert.deepEqual([offered(chats), world.asked, seen.read.length], [["own"], 0, 1]);
});

test("where a model lives is its own address, or the chain's model's when it has none", async (t) => {
  const big = addedModel();
  const { open, first } = setup(t, { added: [big] });
  const { addressOf } = await open();
  assert.equal(addressOf(big).toBase58(), big.address);
  assert.equal(addressOf({ address: null }), first);
});

test("a gated model asks the passes given at the start, and old conversations and passes are swept each minute", async (t) => {
  const { open, after } = setup(t);
  const checked: unknown[] = [];
  let swept = 0;
  const passes: Passes = { rule: () => ({}), check: async (pass) => { checked.push(pass); throw new Error("no pass"); }, sweep: () => { swept += 1; } };
  const chats = await (await open()).start({ passes, gated: (room) => room.id === "own" });
  assert.equal(chats.passes, passes);
  await assert.rejects(chats.send({ chat: null, text: "Hello", client: "1.1.1.1", model: "own", pass: "p" }), /no pass/);
  assert.deepEqual(checked, ["p"]);
  await after(59_999);
  assert.equal(swept, 0);
  await after(1);
  assert.equal(swept, 1);
});

test("a list that keeps a model for holders can't start without a way to check who holds", async (t) => {
  const big = addedModel({ holders: true });
  const { open } = setup(t, { added: [big] });
  const rooms = await open();
  await assert.rejects(rooms.start({ passes: null, gated: (room) => room.holders === true }), /needs a way to check who holds/);
});

test("a model that takes long to read holds nobody up, and is opened once", async (t) => {
  const big = addedModel();
  const { open, seen, world, after } = setup(t, { added: [big], live: [big.address] });
  let readIt = () => {};
  world.reading = new Promise<void>((resolve) => { readIt = resolve; });
  const chats = await (await open()).start(HOLDS_NOTHING_BACK);
  assert.deepEqual(await said(chats, null), { by: "Own", replies: ["Hi"] });
  await after(10 * 60_000);
  assert.equal(seen.read.length, 2);
  readIt();
  await settle();
  assert.deepEqual(offered(chats), ["own", "big"]);
});

test("models that share a tokenizer share one process, and one that turns out wrong leaves it open", async (t) => {
  const big = addedModel({ model: "first" });
  const { open, seen, world } = setup(t, { added: [big], live: [big.address] });
  const rooms = await open();
  world.vocab = BYTES.map(([b]) => [b + 1]);
  await rooms.start(HOLDS_NOTHING_BACK);
  await settle();
  assert.match(seen.logged.at(-1) ?? "", /the tokenizer named first isn't the one/);
  assert.deepEqual([seen.encoders, seen.closed], [[], []]);
});

test("an added model that names the tokenizer of one of the chain's own uses the same process", async (t) => {
  const own = { id: "second", model: "shared", name: "Second", line: "Also the chain's own.", address: null };
  const big = addedModel({ model: "shared" });
  const { open, seen } = setup(t, { added: [own, big], live: [big.address] });
  const chats = await (await open()).start(HOLDS_NOTHING_BACK);
  await settle();
  assert.deepEqual([offered(chats), seen.encoders], [["own", "second", "big"], ["shared"]]);
});

test("the server's log says why a reply failed", async (t) => {
  const { open, seen, world } = setup(t);
  const chats = await (await open()).start(HOLDS_NOTHING_BACK);
  world.unmade = "the node went away";
  await said(chats, "own");
  assert.equal(seen.logged.at(-1), "chats: a reply failed: the node went away");
});
