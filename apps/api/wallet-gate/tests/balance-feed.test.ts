import test from "node:test";
import assert from "node:assert";
import { BalanceFeed } from "../balance-feed.ts";
import { handlersOf } from "./fake-provider.ts";
import { notYet } from "./holders-bench.ts";
import type { BalanceProvider, Connection, Handlers } from "../balance-feed.ts";

const WALLET = "11111111111111111111111111111112";

type World = { slot: number; amount: bigint };
type FakeProvider = BalanceProvider & {
  opened: number;
  refuse: boolean;
  conn: Connection | null;
  handlers: Handlers | null;
  watched: string[];
  reads: [string, number | null][];
  closed: number;
  slot: (n: number) => void;
  balance: (wallet: string, amount: bigint, slot: number) => void;
  drop: () => void;
};
type FeedHolders = ConstructorParameters<typeof BalanceFeed>[0]["holders"];
type Told = [what: string, ...told: unknown[]];

function world(): World {
  return { slot: 100, amount: 5n };
}

function fakeProvider(name: string, w: World): FakeProvider {
  const p: FakeProvider = {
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
    slot: (n) => handlersOf(p).onSlot(n),
    balance: (wallet, amount, slot) => handlersOf(p).onBalance(wallet, amount, slot),
    drop: () => handlersOf(p).onClose(),
  };
  return p;
}

function connectionOf({ conn }: FakeProvider): Connection {
  assert.ok(conn, "the provider hasn't been opened");
  return conn;
}

function fakeHolders(): FeedHolders & { log: Told[]; wallets: string[] } {
  const log: Told[] = [];
  const wallets: string[] = [];
  return {
    log,
    wallets,
    setWatching: (v) => log.push(["watching", v]),
    observe: (wallet, amount, slot) => log.push(["observe", wallet, amount, slot]),
    setUnknown: (v) => log.push(["unknown", v]),
    recheck: async () => void log.push(["recheck"]),
    readByAge: () => {},
    trustFeed: () => {},
    watchedWallets: () => wallets,
  };
}

function feedOf(providers: BalanceProvider[], holders: FeedHolders, clock: { t: number }): BalanceFeed {
  return new BalanceFeed({ providers, holders, now: () => clock.t, log: () => {} });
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
  assert.strictEqual(feed.status().providers.find((p) => p.name === "b")?.up, true);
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
  connectionOf(c).watch = () => false;
  connectionOf(d).watch = async () => false;
  assert.strictEqual(await dark.watch("11111111111111111111111111111113"), false);
});

test("a second watch of a wallet still being subscribed waits for the first and gets its answer", async () => {
  const w = world();
  const a = fakeProvider("a", w);
  const b = fakeProvider("b", w);
  const feed = feedOf([a, b], fakeHolders(), { t: 0 });
  await feed.start();
  let release: (isWatched: boolean) => void = notYet;
  const slow = new Promise<boolean>((r) => (release = r));
  connectionOf(a).watch = () => slow;
  connectionOf(b).watch = () => slow;
  const first = feed.watch(WALLET);
  const second = feed.watch(WALLET);
  release(true);
  assert.deepStrictEqual(await Promise.all([first, second]), [true, true]);
});
