// node --test apps/terminal/access/gate.test.cjs
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { Holders } = require("./holders.cjs");
const { ChatRooms } = require("../../../llm/chats.cjs");
const { gateSettings, gatePlan, holdersFor, Access } = require("./gate.cjs");

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const DAY = 24 * 3600_000;
const sign = (kp, message) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
const NEURON = (whole) => BigInt(Math.round(whole * 1_000_000));

const ENV = {
  HELIUS_API_KEY: "test-key",
  GATE_PROVIDERS: "helius,solanatracker",
  GATE_SOLANATRACKER_RPC_URL: "https://tracker.example/rpc",
  GATE_SOLANATRACKER_WS_URL: "wss://tracker.example/ws",
};

test("the amounts, the test day and the price check are settings in one place, with the ticket's values by default", () => {
  const s = gateSettings(ENV);
  assert.strictEqual(s.minNeuron, 1);
  assert.strictEqual(s.minUsd, 50);
  assert.strictEqual(s.testDayMs, DAY);
  assert.strictEqual(s.testDay, true);
  assert.strictEqual(s.priceMs, 600_000);
  assert.deepStrictEqual(s.providers.map((p) => p.name), ["helius", "solanatracker"]);
  assert.strictEqual(s.providers[0].rpc, "https://mainnet.helius-rpc.com/?api-key=test-key");
  assert.strictEqual(s.providers[0].ws, "wss://mainnet.helius-rpc.com/?api-key=test-key");
  assert.strictEqual(s.providers[1].ws, "wss://tracker.example/ws");

  const o = gateSettings({ ...ENV, GATE_TEST_DAY: "off", GATE_MIN_USD: "75", GATE_MIN_NEURON: "3", GATE_TEST_DAY_HOURS: "6", GATE_PRICE_MINUTES: "5" });
  assert.strictEqual(o.testDay, false);
  assert.strictEqual(o.minUsd, 75);
  assert.strictEqual(o.minNeuron, 3);
  assert.strictEqual(o.testDayMs, 6 * 3600_000);
  assert.strictEqual(o.priceMs, 300_000);
});

test("the gate refuses to start with fewer than two providers, or two that are one company", () => {
  assert.throws(() => gateSettings({ HELIUS_API_KEY: "k", GATE_PROVIDERS: "helius" }), /two/);
  assert.throws(() => gateSettings({ HELIUS_API_KEY: "k" }), /two/);
  assert.throws(() => gateSettings({ ...ENV, GATE_PROVIDERS: "helius,helius" }), /two/);
  assert.throws(() => gateSettings({ ...ENV, GATE_SOLANATRACKER_WS_URL: "" }), /GATE_SOLANATRACKER_WS_URL/);
  assert.throws(() => gateSettings({ GATE_PROVIDERS: "helius,solanatracker", GATE_SOLANATRACKER_RPC_URL: "https://t/rpc", GATE_SOLANATRACKER_WS_URL: "wss://t/ws" }), /HELIUS_API_KEY/);
  assert.throws(() => gateSettings({ ...ENV, GATE_TEST_DAY: "maybe" }), /GATE_TEST_DAY/);
});

test("a model or tool is free or gated by a file that is read again when it changes, with no release", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const file = path.join(dir, "access.json");
  const put = (v, at) => {
    fs.writeFileSync(file, typeof v === "string" ? v : JSON.stringify(v));
    fs.utimesSync(file, at, at);
  };
  const said = [];
  try {
    put({ models: { small: "free", big: "gated" }, tools: { lend: "gated" } }, 1000);
    const access = new Access(file, { log: (m) => said.push(m) });
    assert.strictEqual(access.of("models", "small", "gated"), "free");
    assert.strictEqual(access.of("models", "big", "free"), "gated");
    assert.strictEqual(access.of("tools", "lend", "free"), "gated");
    assert.strictEqual(access.of("tools", "other", "free"), "free");
    put({ models: { small: "gated", big: "free" }, tools: { lend: "free" } }, 2000);
    assert.strictEqual(access.of("models", "small", "free"), "gated");
    assert.strictEqual(access.of("models", "big", "gated"), "free");
    assert.strictEqual(access.of("tools", "lend", "gated"), "free");
    put("{ not json", 3000);
    assert.strictEqual(access.of("models", "small", "free"), "gated");
    assert.strictEqual(said.length, 1);
    put({ models: { small: "sometimes" } }, 4000);
    assert.strictEqual(access.of("models", "small", "free"), "gated");
    assert.strictEqual(said.length, 2);
    assert.throws(() => {
      put({ models: { small: "sometimes" } }, 5000);
      return new Access(file);
    }, /free or gated/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function fakeRoom(id, holders) {
  const sent = [];
  return { id, name: id, line: "", holders, sent, chats: { chats: new Map(), info: () => ({ open: 0, waiting: 0, writing: 0, replies: 0, textMax: 1, maxNew: 1 }), sweep() {}, send: async (chat, raw) => (sent.push(raw), { chat: "c1" }) } };
}

test("a free model works with no wallet, a gated one needs a pass, and switching one takes effect on the next message", async () => {
  const small = fakeRoom("small", false);
  const big = fakeRoom("big", true);
  const mode = new Map([["small", "free"], ["big", "gated"]]);
  const checked = [];
  const passes = {
    rule: () => ({}),
    check: async (pass) => {
      checked.push(pass);
      if (pass !== "good") throw Object.assign(new Error("sign in"), { code: "pass", status: 401 });
    },
    sweep() {},
  };
  const rooms = new ChatRooms([small, big], { live: () => new Set(["small", "big"]), passes, gated: (room) => mode.get(room.id) === "gated" });
  await rooms.send(null, "hi", "1.1.1.1", "small");
  assert.deepStrictEqual(checked, [], "a free model asks nothing of a wallet");
  await assert.rejects(rooms.send(null, "hi", "1.1.1.1", "big", null), { code: "pass" });
  await rooms.send(null, "hi", "1.1.1.1", "big", "good");
  assert.deepStrictEqual(rooms.info().models.map((m) => [m.id, m.holders === true]), [["small", false], ["big", true]]);

  mode.set("small", "gated");
  mode.set("big", "free");
  await assert.rejects(rooms.send(null, "hi", "1.1.1.1", "small", null), { code: "pass" });
  await rooms.send(null, "hi", "1.1.1.1", "big", null);
  assert.deepStrictEqual(rooms.info().models.map((m) => [m.id, m.holders === true]), [["small", true], ["big", false]]);
});

function pricedGate({ testDay = { ms: DAY, minWhole: 1 }, minUsd = 50 } = {}) {
  const clock = { t: Date.parse("2026-12-21T14:00:00.000Z") };
  const solana = { held: new Map(), asked: 0 };
  const market = { usd: 0.0001, asked: 0 };
  const changes = [];
  const holders = new Holders({
    chain: () => CHAIN,
    now: () => clock.t,
    minUsd,
    testDay,
    decimals: 6,
    limits: { priceMs: 600_000, passMs: 7 * DAY },
    balance: async (wallet) => {
      solana.asked += 1;
      return solana.held.get(wallet) || 0n;
    },
    price: async () => {
      market.asked += 1;
      return { usd: market.usd, decimals: 6 };
    },
    onChange: (wallet, ok) => changes.push([wallet, ok]),
  });
  holders.setWatching(true);
  const holder = (whole) => {
    const kp = Keypair.generate();
    solana.held.set(kp.publicKey.toBase58(), NEURON(whole));
    return kp;
  };
  const signIn = (kp) => {
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() });
    return holders.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  };
  const refusal = async (promise) => {
    try {
      await promise;
    } catch (e) {
      return [e.code, e.message];
    }
    return null;
  };
  return { holders, clock, solana, market, changes, holder, signIn, refusal };
}

test("for a day after a wallet first connects, 1 NEURON is enough, and after that $50 is needed", async () => {
  const { holders, clock, market, holder, signIn, refusal } = pricedGate();
  const crumb = holder(1);
  const dust = holder(0.5);
  const whale = holder(500_000);
  const early = await signIn(crumb);
  assert.strictEqual(await holders.check(early.pass), crumb.publicKey.toBase58());
  assert.strictEqual(market.asked, 0, "no price is needed on the test day");
  assert.deepStrictEqual(await refusal(signIn(dust)), ["none", "This wallet holds 0.5 NEURON. During its test day the model is open to wallets that hold at least 1 NEURON."]);
  const rich = await signIn(whale);

  clock.t += DAY - 1;
  assert.strictEqual(await holders.check(early.pass), crumb.publicKey.toBase58());
  clock.t += 2;
  assert.deepStrictEqual(await refusal(holders.check(early.pass)), ["none", "This wallet holds less than $0.01 of NEURON now. The model is open to wallets that hold at least $50 of it."]);
  assert.strictEqual(await holders.check(rich.pass), whale.publicKey.toBase58());
  assert.deepStrictEqual(await refusal(signIn(crumb)), ["none", "This wallet holds less than $0.01 of NEURON. The model is open to wallets that hold at least $50 of it."]);
});

test("with the test day off, $50 is needed from the first connect", async () => {
  const { holder, signIn, refusal } = pricedGate({ testDay: null });
  assert.deepStrictEqual(await refusal(signIn(holder(1))), ["none", "This wallet holds less than $0.01 of NEURON. The model is open to wallets that hold at least $50 of it."]);
  assert.deepStrictEqual(await refusal(signIn(holder(400_000))), ["none", "This wallet holds about $40.00 of NEURON. The model is open to wallets that hold at least $50 of it."]);
  const ok = await signIn(holder(500_000));
  assert.strictEqual(ok.minUsd, 50);
});

test("a wallet that drops below the rule loses access at the moment the change is told, with no timer, and gets it back when it buys in", async () => {
  const { holders, clock, solana, changes, holder, signIn, refusal } = pricedGate({ testDay: null });
  const kp = holder(500_000);
  const wallet = kp.publicKey.toBase58();
  const first = await signIn(kp);
  assert.strictEqual(holders.passing(wallet), true);
  const asked = solana.asked;
  clock.t += 30 * 60_000;
  assert.strictEqual(await holders.check(first.pass), wallet, "a watched balance isn't read again by age");
  assert.strictEqual(solana.asked, asked);

  holders.observe(wallet, NEURON(100), 100);
  assert.strictEqual(holders.passing(wallet), false);
  assert.strictEqual((await refusal(holders.check(first.pass)))[0], "none");
  assert.deepStrictEqual(changes, [[wallet, false]]);

  holders.observe(wallet, 0n, 99);
  assert.strictEqual(holders.passing(wallet), false, "an older block's balance is ignored");
  holders.observe(wallet, NEURON(600_000), 101);
  assert.strictEqual(holders.passing(wallet), true);
  assert.strictEqual(await holders.check(first.pass), wallet, "the pass works again with nothing for the owner to do");
  assert.deepStrictEqual(changes, [[wallet, false], [wallet, true]]);
  assert.strictEqual(solana.asked, asked);
});

test("the price is read once for everyone, and a wallet that got in at $50 keeps passing when the price drops", async () => {
  const { holders, market, changes, holder, signIn } = pricedGate({ testDay: null });
  const a = holder(500_000);
  const b = holder(900_000);
  const c = holder(700_000);
  for (const kp of [a, b, c]) await signIn(kp);
  assert.strictEqual(market.asked, 1);
  market.usd = 0.00009;
  await holders.reprice();
  assert.strictEqual(market.asked, 2, "one request, whoever is watched");
  for (const kp of [a, b, c]) assert.strictEqual(holders.passing(kp.publicKey.toBase58()), true);
  assert.deepStrictEqual(changes, []);
});

test("a wallet on its test day gets no lock, and gets one when it first meets $50 after", async () => {
  const { holders, clock, holder, signIn } = pricedGate();
  const kp = holder(500_000);
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);
  assert.strictEqual(holders.locks.size, 0);
  clock.t += DAY + 1;
  assert.strictEqual(await holders.check(pass), wallet);
  assert.strictEqual(holders.locks.get(wallet), NEURON(500_000));
});

test("while Solana can't be reached, a passing wallet keeps its access for as long as that lasts, and every wallet is checked again when it's back", async () => {
  const { holders, clock, solana, changes, holder, signIn, refusal } = pricedGate({ testDay: null });
  const stays = holder(500_000);
  const sells = holder(500_000);
  const a = await signIn(stays);
  const b = await signIn(sells);
  holders.setUnknown(true);
  solana.held.set(sells.publicKey.toBase58(), 0n);
  const asked = solana.asked;
  clock.t += 3 * 3600_000;
  assert.strictEqual(await holders.check(a.pass), stays.publicKey.toBase58());
  assert.strictEqual(await holders.check(b.pass), sells.publicKey.toBase58(), "unknown isn't low");
  assert.strictEqual(solana.asked, asked, "nothing is asked of a Solana that can't be reached");
  assert.deepStrictEqual(changes, []);
  assert.strictEqual((await refusal(signIn(holder(500_000))))[0], "lookup", "a wallet never seen can't be vouched for");

  holders.setUnknown(false);
  await holders.recheck();
  assert.strictEqual(solana.asked, asked + 2);
  assert.strictEqual(await holders.check(a.pass), stays.publicKey.toBase58());
  assert.strictEqual((await refusal(holders.check(b.pass)))[0], "none");
  assert.deepStrictEqual(changes, [[sells.publicKey.toBase58(), false]]);
});

test("a wallet's first connect is kept across a restart, so a restart doesn't give it a new test day", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-seen-"));
  const seenFile = path.join(dir, "seen.txt");
  const clock = { t: Date.parse("2026-12-21T14:00:00.000Z") };
  const kp = Keypair.generate();
  const make = () =>
    new Holders({ chain: () => CHAIN, now: () => clock.t, minUsd: 50, testDay: { ms: DAY, minWhole: 1 }, seenFile, limits: { passMs: 7 * DAY }, balance: async () => NEURON(1), price: async () => ({ usd: 0.0001, decimals: 6 }) });
  const signIn = (holders) => {
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() });
    return holders.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  };
  try {
    await signIn(make());
    clock.t += 2 * DAY;
    await assert.rejects(signIn(make()), { code: "none" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the record of first connects is bounded: the oldest are dropped, in memory and in the file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-cap-"));
  const seenFile = path.join(dir, "seen.txt");
  const make = () => new Holders({ chain: () => CHAIN, seenFile, seenMax: 3, balance: async () => 0n });
  try {
    const holders = make();
    const wallets = Array.from({ length: 8 }, () => Keypair.generate().publicKey.toBase58());
    wallets.forEach((w, i) => holders.markSeen(w, 1000 + i));
    assert.deepStrictEqual([...holders.firstSeen.keys()], wallets.slice(5));
    assert.deepStrictEqual([...make().firstSeen.keys()], wallets.slice(5));
    assert.ok(fs.readFileSync(seenFile, "utf8").trim().split("\n").length <= 6);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("with no providers set the terminal is told so and keeps gated models closed, and an old HOLDERS_RPC_URL still works as one provider", () => {
  const none = gatePlan({});
  assert.strictEqual(none.mode, "closed");
  assert.match(none.problem, /GATE_PROVIDERS/);
  assert.strictEqual(none.rule.minUsd, 50);
  assert.deepStrictEqual(none.providers, []);

  const legacy = gatePlan({ HOLDERS_RPC_URL: "https://rpc.example/x" });
  assert.strictEqual(legacy.mode, "polled");
  assert.deepStrictEqual(legacy.providers, [{ name: "holders-rpc", rpc: "https://rpc.example/x", ws: null }]);
  assert.match(legacy.problem, /GATE_PROVIDERS/);

  const one = gatePlan({ HELIUS_API_KEY: "k", GATE_PROVIDERS: "helius" });
  assert.strictEqual(one.mode, "closed");
  assert.match(one.problem, /two/);
  assert.ok(!one.problem.includes("k)"), "no key in the message");

  const both = gatePlan(ENV);
  assert.strictEqual(both.mode, "watched");
  assert.strictEqual(both.problem, null);
  assert.strictEqual(both.providers.length, 2);
  assert.throws(() => gatePlan({ ...ENV, GATE_MIN_USD: "lots" }), /GATE_MIN_USD/);
});

test("a wallet whose subscription isn't confirmed, or whose tokens sit in an account the feed can't watch, is read again by age", async () => {
  for (const variant of ["unconfirmed", "uncovered"]) {
    const clock = { t: Date.parse("2026-12-21T14:00:00.000Z") };
    let asked = 0;
    const holders = new Holders({
      chain: () => CHAIN,
      now: () => clock.t,
      minUsd: 50,
      limits: { priceMs: 600_000, passMs: 7 * DAY },
      onWatch: async () => variant !== "unconfirmed",
      balance: async () => {
        asked += 1;
        return variant === "uncovered" ? { amount: NEURON(500_000), slot: null, covered: false } : NEURON(500_000);
      },
      price: async () => ({ usd: 0.0001, decimals: 6 }),
    });
    holders.setWatching(true);
    const kp = Keypair.generate();
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() });
    const first = await holders.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
    assert.strictEqual(asked, 1, variant);
    clock.t += 11 * 60_000;
    assert.strictEqual(await holders.check(first.pass), kp.publicKey.toBase58());
    assert.strictEqual(asked, 2, `${variant}: read again once ten minutes are up`);
  }
});

test("the old HOLDERS_MIN_USD and HOLDERS_MIN_USD_FROM still apply while their GATE_ names aren't set, and the log says the old names are in use", () => {
  const old = gatePlan({ HOLDERS_MIN_USD: "20", HOLDERS_MIN_USD_FROM: "2026-12-22T14:00:00Z" });
  assert.strictEqual(old.rule.minUsd, 20);
  assert.strictEqual(old.rule.minFrom, Date.parse("2026-12-22T14:00:00Z"));
  assert.deepStrictEqual(old.notes.map((n) => n.match(/HOLDERS_MIN_USD(_FROM)?/)[0]), ["HOLDERS_MIN_USD", "HOLDERS_MIN_USD_FROM"]);
  assert.ok(old.notes.every((n) => /GATE_MIN_USD/.test(n)));

  const mixed = gatePlan({ HOLDERS_MIN_USD: "20", GATE_MIN_USD: "75", GATE_MIN_USD_FROM: "2026-12-30T00:00:00Z", HOLDERS_MIN_USD_FROM: "2026-12-22T14:00:00Z" });
  assert.strictEqual(mixed.rule.minUsd, 75);
  assert.strictEqual(mixed.rule.minFrom, Date.parse("2026-12-30T00:00:00Z"));
  assert.deepStrictEqual(mixed.notes, []);

  const fresh = gatePlan({});
  assert.strictEqual(fresh.rule.minUsd, 50);
  assert.strictEqual(fresh.rule.minFrom, null);
  assert.deepStrictEqual(fresh.notes, []);
  assert.throws(() => gatePlan({ HOLDERS_MIN_USD_FROM: "soon" }), /HOLDERS_MIN_USD_FROM/);
  assert.throws(() => gatePlan({ HOLDERS_MIN_USD: "-3" }), /HOLDERS_MIN_USD/);
});

test("started from a closed or polled plan, the free model answers and the gated one stays shut with a 503 for sign-in", async () => {
  for (const [mode, env] of [["closed", {}], ["polled", { HOLDERS_RPC_URL: "https://rpc.example/old" }]]) {
    const plan = gatePlan(env);
    assert.strictEqual(plan.mode, mode);
    const fetched = [];
    const passes = holdersFor(plan, {
      chain: () => CHAIN,
      price: async () => ({ usd: 0.0001, decimals: 6 }),
      fetch: async (url) => {
        fetched.push(url);
        throw new Error("no route");
      },
    });
    const small = fakeRoom("small", false);
    const big = fakeRoom("big", true);
    const rooms = new ChatRooms([small, big], { live: () => new Set(["small", "big"]), passes, gated: (room) => room.holders });
    assert.deepStrictEqual(await rooms.send(null, "hi", "1.1.1.1", "small"), { chat: "c1" }, mode);
    assert.deepStrictEqual(small.sent, ["hi"]);
    await assert.rejects(rooms.send(null, "hi", "1.1.1.1", "big", null), { code: "pass", status: 401 });
    assert.deepStrictEqual(big.sent, []);

    const kp = Keypair.generate();
    const message = passes.prepare({ wallet: kp.publicKey.toBase58() });
    await assert.rejects(passes.signIn({ message, signature: sign(kp, message) }, "1.1.1.1"), { code: "lookup", status: 503 });
    assert.deepStrictEqual(fetched, mode === "polled" ? ["https://rpc.example/old"] : [], mode);
  }
});
