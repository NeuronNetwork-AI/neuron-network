import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { NEURON_MINT } from "../index.ts";
import { itemAt, newWallet } from "./holders-bench.ts";
import { websocketProvider } from "../websocket-provider.ts";
import { BareSocket } from "./bare-socket.ts";
import { fakeFetch } from "./fake-fetch.ts";
import type { Handlers } from "../balance-feed.ts";

const WALLET = "11111111111111111111111111111112";
const turn = () => new Promise((resolve) => setImmediate(resolve));

type Call = { id: number; method: string; params: [string, { encoding: string }, { minContextSlot: number }] };

const only = (handlers: Partial<Handlers>): Handlers => handlers as Handlers;

class FakeSocket extends BareSocket {
  static last: FakeSocket;
  url: string;
  sent: Call[];
  constructor(url: string) {
    super();
    this.url = url;
    this.sent = [];
    FakeSocket.last = this;
    setImmediate(() => this.onopen && this.onopen());
  }
  override send(text: string) {
    const m: Call = JSON.parse(text);
    this.sent.push(m);
    setImmediate(() => this.onmessage({ data: JSON.stringify({ jsonrpc: "2.0", id: m.id, result: 1000 + m.id }) }));
  }
  push(obj: object) {
    this.onmessage({ data: JSON.stringify(obj) });
  }
}

class FlakySocket extends FakeSocket {
  static fail: (m: Call, sent: Call[]) => boolean;
  override send(text: string) {
    const m: Call = JSON.parse(text);
    this.sent.push(m);
    const bad = m.method === "accountSubscribe" && FlakySocket.fail(m, this.sent);
    setImmediate(() => this.onmessage({ data: JSON.stringify(bad ? { jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "busy" } } : { jsonrpc: "2.0", id: m.id, result: 1000 + m.id }) }));
  }
}

const flaky = async (fail: typeof FlakySocket.fail) => {
  FlakySocket.fail = fail;
  const p = websocketProvider({ name: "x", rpc: "https://rpc.example", ws: "wss://ws.example", mint: NEURON_MINT, WebSocketImpl: FlakySocket, fetch: fakeFetch(async () => ({ ok: true, json: async () => ({}) })), retryMs: 1 });
  const conn = await p.open({ onSlot() {}, onBalance() {}, onMiss() {}, onClose() {} });
  return { conn, socket: FakeSocket.last };
};

test("the websocket provider counts blocks, watches the wallet's token accounts, and reads the balance at the block a change came in", async () => {
  const fetched: Call[] = [];
  const fetch = fakeFetch(async (_url, init) => {
    const body = JSON.parse(init.body);
    fetched.push(body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: "2.0", id: 1, result: { context: { slot: 512 }, value: [{ account: { data: { parsed: { info: { mint: NEURON_MINT, owner: WALLET, tokenAmount: { amount: "42" } } } } } }] } }),
    };
  });
  const slots: (number | null)[] = [];
  const balances: unknown[][] = [];
  let closed = 0;
  const p = websocketProvider({ name: "x", rpc: "https://rpc.example", ws: "wss://ws.example", mint: NEURON_MINT, WebSocketImpl: FakeSocket, fetch });
  const conn = await p.open(only({ onSlot: (s) => slots.push(s), onBalance: (...a) => balances.push(a), onClose: () => closed++ }));
  const socket = FakeSocket.last;
  assert.equal(socket.url, "wss://ws.example");
  assert.deepEqual(socket.sent.map((m) => m.method), ["slotSubscribe"]);
  socket.push({ jsonrpc: "2.0", method: "slotNotification", params: { subscription: 1000, result: { slot: 77 } } });
  assert.deepEqual(slots, [77]);

  conn.watch(WALLET);
  await new Promise((r) => setImmediate(r));
  const subs = socket.sent.filter((m) => m.method === "accountSubscribe");
  assert.equal(subs.length, 2, "the token program's account and Token-2022's");
  assert.ok(subs.every((m) => m.params[1].encoding === "jsonParsed"));
  const id = itemAt(subs, 0).id + 1000;
  socket.push({ jsonrpc: "2.0", method: "accountNotification", params: { subscription: id, result: { context: { slot: 510 }, value: {} } } });
  await new Promise((r) => setImmediate(r));
  assert.equal(fetched[0]?.method, "getTokenAccountsByOwner");
  assert.equal(fetched[0]?.params[2].minContextSlot, 510);
  assert.deepEqual(balances, [[WALLET, 42n, 512, true]]);

  assert.deepEqual(await conn.read(WALLET, 400), { amount: 42n, slot: 512, covered: true });
  socket.onclose();
  assert.equal(closed, 1);
});

test("a subscription that fails is tried again, and watching is confirmed only when both token accounts are subscribed", async () => {
  const { conn, socket } = await flaky((m, sent) => sent.filter((s) => s.method === "accountSubscribe").length === 1);
  assert.equal(await conn.watch(WALLET), true);
  assert.equal(socket.sent.filter((m) => m.method === "accountSubscribe").length, 3);

  const dead = await flaky(() => true);
  assert.equal(await dead.conn.watch(WALLET), false);
});

test("letting go of a wallet unsubscribes its token accounts", async () => {
  const { conn, socket } = await flaky(() => false);
  assert.equal(await conn.watch(WALLET), true);
  conn.unwatch?.(WALLET);
  const gone = socket.sent.filter((m) => m.method === "accountUnsubscribe");
  assert.equal(gone.length, 2);
  assert.deepEqual(gone.map((m) => m.params[0]).sort(), [1002, 1003]);
});

test("the websocket provider says when a wallet's tokens sit in an account it doesn't watch", async () => {
  const elsewhere = { pubkey: NEURON_MINT, account: { data: { parsed: { info: { mint: NEURON_MINT, owner: WALLET, tokenAmount: { amount: "42" } } } } } };
  const fetch = fakeFetch(async () => ({ ok: true, json: async () => ({ result: { context: { slot: 512 }, value: [elsewhere] } }) }));
  const told: unknown[][] = [];
  const p = websocketProvider({ name: "x", rpc: "https://rpc.example", ws: "wss://ws.example", mint: NEURON_MINT, WebSocketImpl: FakeSocket, fetch });
  const conn = await p.open({ onSlot() {}, onBalance: (...a) => told.push(a), onMiss() {}, onClose() {} });
  const socket = FakeSocket.last;
  conn.watch(WALLET);
  await new Promise((r) => setImmediate(r));
  const { id } = itemAt(socket.sent.filter((m) => m.method === "accountSubscribe"), 0);

  socket.push({ method: "accountNotification", params: { subscription: id + 1000, result: { context: { slot: 510 } } } });
  await new Promise((r) => setImmediate(r));

  assert.deepEqual([told, (await conn.read(WALLET, null)).covered], [[[WALLET, 42n, 512, false]], false]);
});

class BehavingSocket extends BareSocket {
  static last: BehavingSocket;
  declare closed: boolean | undefined;
  override close() {
    this.closed = true;
  }
}

function socketThat(behave: (socket: BehavingSocket) => void) {
  return class extends BehavingSocket {
    constructor() {
      super();
      BehavingSocket.last = this;
      setImmediate(() => behave(this));
    }
  };
}
const provider = (WebSocketImpl: typeof BehavingSocket, openMs = 10_000) => websocketProvider({ name: "x", rpc: "http://rpc.invalid", ws: "ws://ws.invalid", mint: NEURON_MINT, WebSocketImpl, openMs, answerMs: 20 });

test("a websocket that never opens is given up on and closed", async () => {
  const opening = provider(socketThat(() => {}), 10).open(only({}));

  await assert.rejects(opening, /no answer/);

  assert.equal(BehavingSocket.last.closed, true);
});

test("a websocket that fails to connect is reported", async () => {
  const opening = provider(socketThat((s) => s.onerror())).open(only({}));

  await assert.rejects(opening, /couldn't connect/);
});

test("a message that isn't JSON is passed over and the next one is still read", async () => {
  const slots: (number | null)[] = [];
  await provider(socketThat((s) => s.onopen())).open(only({ onSlot: (slot) => slots.push(slot) }));

  BehavingSocket.last.onmessage({ data: "<html>busy</html>" });
  BehavingSocket.last.onmessage({ data: JSON.stringify({ method: "slotNotification", params: { result: { slot: 9 } } }) });

  assert.deepEqual(slots, [9]);
});

test("a subscription nobody answers is given five seconds, three times, half a second apart, and then isn't confirmed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent: string[] = [];
  class Silent extends BareSocket {
    static last: Silent;
    constructor() {
      super();
      Silent.last = this;
    }
    override send(text: string) {
      sent.push(JSON.parse(text).method);
    }
  }
  const opening = websocketProvider({ name: "x", rpc: "rpc", ws: "ws", mint: NEURON_MINT, WebSocketImpl: Silent }).open(only({}));
  Silent.last.onopen();
  const connection = await opening;
  let confirmed: unknown = null;
  Promise.resolve(connection.watch(Keypair.generate().publicKey.toBase58())).then((v) => (confirmed = v));
  const asked = () => sent.filter((method) => method === "accountSubscribe").length;
  const pass = async (ms: number) => {
    t.mock.timers.tick(ms);
    await turn();
  };

  const counts: number[] = [];
  for (const ms of [4999, 1, 499, 1, 5000, 500, 5000]) {
    await pass(ms);
    counts.push(asked());
  }
  assert.deepEqual([counts, confirmed], [[2, 2, 2, 4, 4, 6, 6], null]);
  await pass(500);

  assert.equal(confirmed, false);
});

test("a websocket is given ten seconds to open", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let closed = 0;
  class Silent extends BareSocket {
    override close() {
      closed += 1;
    }
  }
  const opening = websocketProvider({ name: "x", rpc: "rpc", ws: "ws", mint: NEURON_MINT, WebSocketImpl: Silent }).open(only({}));

  t.mock.timers.tick(9999);
  assert.equal(closed, 0);
  t.mock.timers.tick(1);

  await assert.rejects(opening, { message: "no answer" });
  assert.equal(closed, 1);
});

test("a change whose balance can't be read is told as missed", async () => {
  const missed: string[] = [];
  class Socket extends BareSocket {
    static last: Socket;
    constructor() {
      super();
      Socket.last = this;
    }
    override send(text: string) {
      const { id } = JSON.parse(text);
      setImmediate(() => this.onmessage({ data: JSON.stringify({ id, result: id }) }));
    }
  }
  const opening = websocketProvider({ name: "x", rpc: "rpc", ws: "ws", mint: NEURON_MINT, WebSocketImpl: Socket, fetch: fakeFetch(async () => ({ ok: false, status: 500 })) }).open(only({ onMiss: (wallet) => missed.push(wallet) }));
  const socket = Socket.last;
  socket.onopen();
  const connection = await opening;
  const wallet = newWallet();
  await connection.watch(wallet);

  socket.onmessage({ data: JSON.stringify({ method: "accountNotification", params: { subscription: 2, result: { context: { slot: 9 } } } }) });
  await turn();

  assert.deepEqual(missed, [wallet]);
});
