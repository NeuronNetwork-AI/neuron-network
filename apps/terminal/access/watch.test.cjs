// node --test apps/terminal/access/watch.test.cjs
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { BalanceFeed, wsProvider, coveredBy } = require("./watch.cjs");

const WALLET = "11111111111111111111111111111112";
const MINT = "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump";

function world() {
  return { slot: 100, amount: 5n };
}

/** A provider over a made-up chain: `emit*` is what the provider tells, `down` and `reopen` its connection. */
function fakeProvider(name, w) {
  const p = {
    name,
    opened: 0,
    refuse: false,
    conn: null,
    handlers: null,
    watched: [],
    reads: [],
    closed: 0,
    async open(handlers) {
      if (p.refuse) throw new Error(`${name} is down`);
      p.opened += 1;
      p.handlers = handlers;
      p.watched = [];
      p.conn = {
        watch: (wallet) => p.watched.push(wallet),
        read: async (wallet, minSlot) => {
          p.reads.push([wallet, minSlot]);
          return { amount: w.amount, slot: Math.max(w.slot, minSlot || 0) };
        },
        close: () => (p.closed += 1),
      };
      return p.conn;
    },
    slot: (n) => p.handlers.onSlot(n),
    balance: (wallet, amount, slot) => p.handlers.onBalance(wallet, amount, slot),
    drop: () => p.handlers.onClose(),
  };
  return p;
}

function fakeHolders() {
  const log = [];
  const wallets = [];
  return {
    log,
    wallets,
    setWatching: (v) => log.push(["watching", v]),
    observe: (wallet, amount, slot) => log.push(["observe", wallet, amount, slot]),
    setUnknown: (v) => log.push(["unknown", v]),
    recheck: async () => log.push(["recheck"]),
    readByAge: () => {},
    trustFeed: () => {},
    watchedWallets: () => wallets,
  };
}

function feedOf(providers, holders, clock) {
  return new BalanceFeed({ providers, holders, now: () => clock.t, staleMs: 30_000, log: () => {} });
}

test("a balance change told by either provider reaches the gate with the block it was read at", async () => {
  const w = world();
  const a = fakeProvider("a", w);
  const b = fakeProvider("b", w);
  const holders = fakeHolders();
  const feed = feedOf([a, b], holders, { t: 0 });
  await feed.start();
  holders.wallets.push(WALLET);
  feed.watch(WALLET);
  assert.deepStrictEqual(a.watched, [WALLET]);
  assert.deepStrictEqual(b.watched, [WALLET]);
  a.balance(WALLET, 0n, 105);
  b.balance(WALLET, 7n, 106);
  assert.deepStrictEqual(holders.log.filter((e) => e[0] === "observe"), [["observe", WALLET, 0n, 105], ["observe", WALLET, 7n, 106]]);
});

test("the gate refuses to start with fewer than two providers", async () => {
  const w = world();
  await assert.rejects(feedOf([fakeProvider("a", w)], fakeHolders(), { t: 0 }).start(), /two/);
});

test("one provider going down misses no change: the other tells it, and the first is opened again", async () => {
  const w = world();
  const a = fakeProvider("a", w);
  const b = fakeProvider("b", w);
  const holders = fakeHolders();
  const clock = { t: 0 };
  const feed = feedOf([a, b], holders, clock);
  await feed.start();
  holders.wallets.push(WALLET);
  feed.watch(WALLET);
  a.refuse = true;
  a.drop();
  b.balance(WALLET, 0n, 120);
  assert.deepStrictEqual(holders.log.filter((e) => e[0] === "observe"), [["observe", WALLET, 0n, 120]]);
  assert.ok(!holders.log.some((e) => e[0] === "unknown" && e[1] === true), "one provider left isn't unknown");
  await feed.tick();
  assert.strictEqual(a.opened, 1, "still down");
  a.refuse = false;
  await feed.tick();
  assert.strictEqual(a.opened, 2);
  assert.deepStrictEqual(a.watched, [WALLET], "its wallets are watched again");
});

test("a provider whose connection stays open but stops moving is found by the block count and replaced", async () => {
  const w = world();
  const a = fakeProvider("a", w);
  const b = fakeProvider("b", w);
  const holders = fakeHolders();
  const clock = { t: 0 };
  const feed = feedOf([a, b], holders, clock);
  await feed.start();
  holders.wallets.push(WALLET);
  feed.watch(WALLET);
  a.slot(100);
  b.slot(100);
  clock.t = 20_000;
  b.slot(150);
  await feed.tick();
  assert.strictEqual(a.opened, 1, "quiet for 20 s is not yet silent");
  clock.t = 40_000;
  b.slot(200);
  await feed.tick();
  assert.strictEqual(a.closed, 1);
  assert.strictEqual(a.opened, 2);
  assert.strictEqual(b.opened, 1, "the one still counting blocks is left alone");
  b.balance(WALLET, 0n, 205);
  assert.deepStrictEqual(holders.log.filter((e) => e[0] === "observe").pop(), ["observe", WALLET, 0n, 205]);
});

test("after a reconnect the balance is read again from the last block seen, so a change made meanwhile is caught", async () => {
  const w = world();
  const a = fakeProvider("a", w);
  const b = fakeProvider("b", w);
  const holders = fakeHolders();
  const clock = { t: 0 };
  const feed = feedOf([a, b], holders, clock);
  await feed.start();
  holders.wallets.push(WALLET);
  feed.watch(WALLET);
  a.slot(300);
  b.slot(310);
  a.drop();
  b.drop();
  w.amount = 0n;
  w.slot = 400;
  await feed.tick();
  assert.deepStrictEqual(a.reads[0], [WALLET, 310]);
  assert.deepStrictEqual(holders.log.filter((e) => e[0] === "observe").pop(), ["observe", WALLET, 0n, 400]);
});

test("with both providers down nothing is told as low, and when one is back every wallet is checked again", async () => {
  const w = world();
  const a = fakeProvider("a", w);
  const b = fakeProvider("b", w);
  const holders = fakeHolders();
  const clock = { t: 0 };
  const feed = feedOf([a, b], holders, clock);
  await feed.start();
  holders.wallets.push(WALLET);
  feed.watch(WALLET);
  a.refuse = true;
  b.refuse = true;
  a.drop();
  b.drop();
  assert.deepStrictEqual(holders.log.filter((e) => e[0] === "unknown"), [["unknown", true]]);
  for (let i = 0; i < 8; i += 1) {
    clock.t += 10 * 60_000;
    await feed.tick();
  }
  assert.ok(clock.t > 3600_000);
  assert.strictEqual(holders.log.filter((e) => e[0] === "observe").length, 0);
  assert.strictEqual(holders.log.filter((e) => e[0] === "unknown").length, 1, "said once");
  assert.strictEqual(feed.status().providers.every((p) => !p.up), true);

  b.refuse = false;
  await feed.tick();
  const tail = holders.log.slice(holders.log.findIndex((e) => e[0] === "unknown") + 1).map((e) => e[0]);
  assert.deepStrictEqual(tail.filter((x) => x === "unknown" || x === "recheck"), ["unknown", "recheck"]);
  assert.deepStrictEqual(holders.log.filter((e) => e[0] === "unknown").map((e) => e[1]), [true, false]);
  assert.strictEqual(feed.status().providers.find((p) => p.name === "b").up, true);
});

class FakeSocket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    FakeSocket.last = this;
    setImmediate(() => this.onopen && this.onopen());
  }
  send(text) {
    const m = JSON.parse(text);
    this.sent.push(m);
    setImmediate(() => this.onmessage({ data: JSON.stringify({ jsonrpc: "2.0", id: m.id, result: 1000 + m.id }) }));
  }
  push(obj) {
    this.onmessage({ data: JSON.stringify(obj) });
  }
  close() {
    this.closed = true;
  }
}

test("the websocket provider counts blocks, watches the wallet's token accounts, and reads the balance at the block a change came in", async () => {
  const fetched = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    fetched.push(body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: "2.0", id: 1, result: { context: { slot: 512 }, value: [{ account: { data: { parsed: { info: { mint: MINT, owner: WALLET, tokenAmount: { amount: "42" } } } } } }] } }),
    };
  };
  const slots = [];
  const balances = [];
  let closed = 0;
  const p = wsProvider({ name: "x", rpc: "https://rpc.example", ws: "wss://ws.example", mint: MINT, WebSocketImpl: FakeSocket, fetch });
  const conn = await p.open({ onSlot: (s) => slots.push(s), onBalance: (...a) => balances.push(a), onClose: () => closed++ });
  const socket = FakeSocket.last;
  assert.strictEqual(socket.url, "wss://ws.example");
  assert.deepStrictEqual(socket.sent.map((m) => m.method), ["slotSubscribe"]);
  socket.push({ jsonrpc: "2.0", method: "slotNotification", params: { subscription: 1000, result: { slot: 77 } } });
  assert.deepStrictEqual(slots, [77]);

  conn.watch(WALLET);
  await new Promise((r) => setImmediate(r));
  const subs = socket.sent.filter((m) => m.method === "accountSubscribe");
  assert.strictEqual(subs.length, 2, "the token program's account and Token-2022's");
  assert.ok(subs.every((m) => m.params[1].encoding === "jsonParsed"));
  const id = subs[0].id + 1000;
  socket.push({ jsonrpc: "2.0", method: "accountNotification", params: { subscription: id, result: { context: { slot: 510 }, value: {} } } });
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(fetched[0].method, "getTokenAccountsByOwner");
  assert.strictEqual(fetched[0].params[2].minContextSlot, 510);
  assert.deepStrictEqual(balances, [[WALLET, 42n, 512, true]]);

  assert.deepStrictEqual(await conn.read(WALLET, 400), { amount: 42n, slot: 512, covered: true });
  socket.onclose();
  assert.strictEqual(closed, 1);
});

class FlakySocket extends FakeSocket {
  send(text) {
    const m = JSON.parse(text);
    this.sent.push(m);
    const bad = m.method === "accountSubscribe" && FlakySocket.fail(m, this.sent);
    setImmediate(() => this.onmessage({ data: JSON.stringify(bad ? { jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "busy" } } : { jsonrpc: "2.0", id: m.id, result: 1000 + m.id }) }));
  }
}

const flaky = async (fail) => {
  FlakySocket.fail = fail;
  const p = wsProvider({ name: "x", rpc: "https://rpc.example", ws: "wss://ws.example", mint: MINT, WebSocketImpl: FlakySocket, fetch: async () => ({ ok: true, json: async () => ({}) }), retryMs: 1 });
  const conn = await p.open({ onSlot() {}, onBalance() {}, onMiss() {}, onClose() {} });
  return { conn, socket: FakeSocket.last };
};

test("a subscription that fails is tried again, and watching is confirmed only when both token accounts are subscribed", async () => {
  const { conn, socket } = await flaky((m, sent) => sent.filter((s) => s.method === "accountSubscribe").length === 1);
  assert.strictEqual(await conn.watch(WALLET), true);
  assert.strictEqual(socket.sent.filter((m) => m.method === "accountSubscribe").length, 3);

  const dead = await flaky(() => true);
  assert.strictEqual(await dead.conn.watch(WALLET), false);
});

test("letting go of a wallet unsubscribes its token accounts", async () => {
  const { conn, socket } = await flaky(() => false);
  assert.strictEqual(await conn.watch(WALLET), true);
  conn.unwatch(WALLET);
  const gone = socket.sent.filter((m) => m.method === "accountUnsubscribe");
  assert.strictEqual(gone.length, 2);
  assert.deepStrictEqual(gone.map((m) => m.params[0]).sort(), [1002, 1003]);
});

test("the feed says whether a wallet's watching was confirmed by any provider", async () => {
  const w = world();
  const a = fakeProvider("a", w);
  const b = fakeProvider("b", w);
  const feed = feedOf([a, b], fakeHolders(), { t: 0 });
  await feed.start();
  assert.strictEqual(await feed.watch(WALLET), true);
  const c = fakeProvider("c", w);
  const d = fakeProvider("d", w);
  const dark = feedOf([c, d], fakeHolders(), { t: 0 });
  await dark.start();
  c.conn.watch = () => false;
  d.conn.watch = async () => false;
  assert.strictEqual(await dark.watch("11111111111111111111111111111113"), false);
});

test("a balance is covered by the feed only when every token account it adds up is one the feed watches", () => {
  const { PublicKey } = require("@solana/web3.js");
  const ata = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  const mine = PublicKey.findProgramAddressSync([new PublicKey(WALLET).toBuffer(), new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA").toBuffer(), new PublicKey(MINT).toBuffer()], ata)[0].toBase58();
  assert.strictEqual(coveredBy(WALLET, MINT, []), true);
  assert.strictEqual(coveredBy(WALLET, MINT, [mine]), true);
  assert.strictEqual(coveredBy(WALLET, MINT, [mine, WALLET]), false);
});

test("a second watch of a wallet still being subscribed waits for the first and gets its answer", async () => {
  const w = world();
  const a = fakeProvider("a", w);
  const b = fakeProvider("b", w);
  const feed = feedOf([a, b], fakeHolders(), { t: 0 });
  await feed.start();
  let release;
  const slow = new Promise((r) => (release = r));
  a.conn.watch = () => slow;
  b.conn.watch = () => slow;
  const first = feed.watch(WALLET);
  const second = feed.watch(WALLET);
  release(true);
  assert.deepStrictEqual(await Promise.all([first, second]), [true, true]);
});

test("the websocket provider says when a wallet's tokens sit in an account it doesn't watch", async () => {
  const elsewhere = { pubkey: MINT, account: { data: { parsed: { info: { mint: MINT, owner: WALLET, tokenAmount: { amount: "42" } } } } } };
  const fetch = async () => ({ ok: true, json: async () => ({ result: { context: { slot: 512 }, value: [elsewhere] } }) });
  const told = [];
  const p = wsProvider({ name: "x", rpc: "https://rpc.example", ws: "wss://ws.example", mint: MINT, WebSocketImpl: FakeSocket, fetch });
  const conn = await p.open({ onSlot() {}, onBalance: (...a) => told.push(a), onMiss() {}, onClose() {} });
  const socket = FakeSocket.last;
  conn.watch(WALLET);
  await new Promise((r) => setImmediate(r));
  const { id } = socket.sent.find((m) => m.method === "accountSubscribe");

  socket.push({ method: "accountNotification", params: { subscription: id + 1000, result: { context: { slot: 510 } } } });
  await new Promise((r) => setImmediate(r));

  assert.deepStrictEqual([told, (await conn.read(WALLET, null)).covered], [[[WALLET, 42n, 512, false]], false]);
});
