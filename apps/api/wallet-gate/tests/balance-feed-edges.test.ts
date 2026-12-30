import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BalanceFeed } from "../balance-feed.ts";
import { Holders } from "../index.ts";
import { PLENTY, fakeProvider, handlersOf } from "./fake-provider.ts";
import { notYet } from "./holders-bench.ts";
import type { TakenBalance } from "../balance-feed.ts";
import type { Limits } from "../limits.ts";

async function signIn(holders: Holders, keypair = Keypair.generate()) {
  const wallet = keypair.publicKey.toBase58();
  const message = holders.prepare({ wallet }).sign;
  const signature = Buffer.from(ed25519.sign(Buffer.from(message), keypair.secretKey.slice(0, 32))).toString("base64");
  const { pass } = await holders.signIn({ message, signature }, "1.1.1.1");
  return { keypair, wallet, pass };
}

async function watchedWallet({ bConfirms = true, limits = {} }: { bConfirms?: boolean; limits?: Partial<Limits> } = {}) {
  const clock = { t: 0 };
  const changes: boolean[] = [];
  const lookups: string[] = [];
  const [a, b] = [fakeProvider("a"), fakeProvider("b")];
  b.confirms = bConfirms;
  let feed: BalanceFeed;
  const holders = new Holders({
    site: "https://neuronnetwork.dev",
    chain: () => "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B",
    now: () => clock.t,
    limits,
    balance: async (wallet) => (lookups.push(wallet), PLENTY),
    onWatch: (wallet) => feed.watch(wallet),
    onChange: (wallet, ok) => changes.push(ok),
  });
  feed = new BalanceFeed({ providers: [a, b], holders, now: () => clock.t });
  await feed.start();
  const { keypair, wallet, pass } = await signIn(holders);
  return { feed, holders, clock, changes, lookups, keypair, wallet, pass, a, b };
}
type World = Awaited<ReturnType<typeof watchedWallet>>;

test("both providers telling the same change say it once", async () => {
  const { a, b, wallet, changes } = await watchedWallet();

  handlersOf(a).onBalance(wallet, 0n, 105);
  handlersOf(b).onBalance(wallet, 0n, 105);

  assert.deepEqual(changes, [false]);
});

test("a change told while the read after a reconnect is under way isn't undone by that read", async () => {
  const { feed, holders, a, b, wallet } = await watchedWallet();
  let answer: (told: TakenBalance) => void = notYet;
  let asked: () => void = notYet;
  const reading = new Promise<void>((r) => (asked = r));
  a.read = () => new Promise((r) => ((answer = r), asked()));
  handlersOf(a).onClose();
  const ticking = feed.tick();
  await reading;

  handlersOf(b).onBalance(wallet, 0n, 320);
  answer({ amount: PLENTY, slot: 310 });
  await ticking;

  assert.equal(holders.passing(wallet), false);
});

test("a read that fails after a reconnect is made again at the next tick", async () => {
  const { feed, holders, a, wallet } = await watchedWallet();
  a.read = async () => {
    throw new Error("behind");
  };
  handlersOf(a).onClose();
  await feed.tick();
  const before = holders.passing(wallet);

  a.read = async () => ({ amount: 0n, slot: 400 });
  await feed.tick();

  assert.deepEqual([before, holders.passing(wallet)], [true, false]);
});

test("a change whose balance couldn't be read is read at the next tick", async () => {
  const { feed, holders, a, wallet } = await watchedWallet();
  a.read = async () => ({ amount: 0n, slot: 400 });

  handlersOf(a).onMiss(wallet);
  await feed.tick();

  assert.equal(holders.passing(wallet), false);
});

test("a connection quiet for exactly 30 seconds is kept, and replaced a millisecond later", async () => {
  const { feed, clock, a } = await watchedWallet();

  clock.t = 30_000;
  await feed.tick();
  const atLimit = a.opened;
  clock.t = 30_001;
  await feed.tick();

  assert.deepEqual([atLimit, a.opened], [1, 2]);
});

test("a wallet nobody holds a pass for any more is let go by both providers", async () => {
  const { feed, holders, clock, a, b, wallet } = await watchedWallet();
  clock.t = 24 * 3600_000;
  holders.sweep();

  await feed.tick();

  assert.deepEqual([a.unwatched, b.unwatched, feed.status().watched], [[wallet], [wallet], 0]);
});

test("two providers of one company don't start the feed", async () => {
  const feed = new BalanceFeed({ providers: [fakeProvider("a"), fakeProvider("a")], holders: {} as Holders });

  await assert.rejects(feed.start(), /two different Solana providers, and has 1/);
});

test("a wallet no provider confirms after a reconnect is read again by age", async () => {
  const { feed, holders, clock, lookups, pass, a, b } = await watchedWallet();
  a.confirms = false;
  b.confirms = false;
  handlersOf(a).onClose();
  handlersOf(b).onClose();
  await feed.tick();
  const before = lookups.length;

  clock.t = 11 * 60_000;
  await holders.check(pass);

  assert.equal(lookups.length, before + 1);
});

test("a wallet one provider confirms after a reconnect stays watched and isn't read by age", async () => {
  const { feed, holders, clock, lookups, pass, a, b } = await watchedWallet();
  a.confirms = false;
  handlersOf(a).onClose();
  handlersOf(b).onClose();
  await feed.tick();
  const before = lookups.length;

  clock.t = 11 * 60_000;
  await holders.check(pass);

  assert.equal(lookups.length, before);
});

test("a wallet is read again by age once the only provider that confirmed it can't be opened", async () => {
  const { feed, holders, clock, lookups, pass, a } = await watchedWallet({ bConfirms: false });
  a.open = async () => {
    throw new Error("down");
  };
  handlersOf(a).onClose();
  await feed.tick();
  const before = lookups.length;

  clock.t = 11 * 60_000;
  await holders.check(pass);

  assert.equal(lookups.length, before + 1);
});

test("after an outage of both providers, wallets they confirm again aren't read by age", async () => {
  const { feed, holders, clock, lookups, pass, a, b } = await watchedWallet();
  const open = [a.open, b.open] as const;
  a.open = b.open = async () => {
    throw new Error("down");
  };
  handlersOf(a).onClose();
  handlersOf(b).onClose();
  await feed.tick();
  [a.open, b.open] = open;
  await feed.tick();
  const before = lookups.length;

  clock.t = 11 * 60_000;
  await holders.check(pass);

  assert.equal(lookups.length, before);
});

const settled = () => new Promise((r) => setImmediate(r));

test("a sale between the read after a reconnect and the watch being confirmed is seen", async () => {
  const { feed, holders, a, b, wallet, pass } = await watchedWallet();
  let confirm: (isConfirmed: boolean) => void = notYet;
  a.confirms = b.confirms = new Promise((r) => (confirm = r));
  handlersOf(a).onClose();
  handlersOf(b).onClose();
  await feed.tick();
  const before = holders.passing(wallet);

  a.read = b.read = async () => ({ amount: 0n, slot: 205 });
  confirm(true);
  await settled();

  assert.equal(before, true);
  await assert.rejects(holders.check(pass), { code: "none" });
});

test("a wallet whose watch is confirmed late isn't read by age because the other provider is down", async () => {
  const { feed, holders, clock, lookups, pass, a, b } = await watchedWallet();
  let confirm: (isConfirmed: boolean) => void = notYet;
  a.confirms = new Promise((r) => (confirm = r));
  b.open = async () => {
    throw new Error("down");
  };
  handlersOf(a).onClose();
  handlersOf(b).onClose();
  await feed.tick();
  confirm(true);
  await settled();
  const before = lookups.length;

  clock.t = 11 * 60_000;
  await holders.check(pass);

  assert.equal(lookups.length, before);
});

test("a wallet read by age is trusted to the feed again once a provider confirms it", async () => {
  const { feed, holders, clock, lookups, pass, a, b } = await watchedWallet();
  a.confirms = b.confirms = false;
  handlersOf(a).onClose();
  handlersOf(b).onClose();
  await feed.tick();
  a.confirms = true;
  handlersOf(a).onClose();
  await feed.tick();
  await settled();
  const before = lookups.length;

  clock.t = 11 * 60_000;
  await holders.check(pass);

  assert.equal(lookups.length, before);
});

test("a wallet whose pass outlived a restart is watched from the start, so a sale is told at once", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "watch-edges-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const passesFile = path.join(dir, "passes.json");
  const clock = { t: 0 };
  const lookups: string[] = [];
  const restarted = () => new Holders({ site: "https://neuronnetwork.dev", chain: () => "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B", now: () => clock.t, passesFile, balance: async (wallet) => (lookups.push(wallet), PLENTY) });
  const { wallet, pass } = await signIn(restarted());
  const holders = restarted();
  const [a, b] = [fakeProvider("a"), fakeProvider("b")];
  const feed = new BalanceFeed({ providers: [a, b], holders, now: () => clock.t });
  await feed.start();
  await settled();
  await holders.check(pass);
  clock.t = 11 * 60_000;
  await holders.check(pass);
  clock.t = 22 * 60_000;
  const before = lookups.length;
  await holders.check(pass);
  const after = lookups.length;

  handlersOf(a).onBalance(wallet, 0n, 300);

  assert.deepEqual([a.watched, b.watched, after], [[wallet], [wallet], before]);
  await assert.rejects(holders.check(pass), { code: "none" });
});

test("a connection still being opened isn't opened a second time", async () => {
  const { feed, a } = await watchedWallet();
  const open = a.open;
  let opening = 0;
  let finish: () => void = notYet;
  a.open = (handlers) => {
    opening += 1;
    return new Promise((r) => (finish = () => r(open(handlers))));
  };
  handlersOf(a).onClose();
  const first = feed.tick();
  await feed.tick();
  finish();
  await first;

  assert.deepEqual([opening, feed.status().providers[0]?.up], [1, true]);
});

async function lookupsAfterElevenMinutes({ holders, clock, lookups, pass }: Pick<World, "holders" | "clock" | "lookups" | "pass">) {
  const before = lookups.length;
  clock.t += 11 * 60_000;
  await holders.check(pass);
  return lookups.length - before;
}

test("a wallet that moves its tokens to an account the feed can't watch is read again by age", async () => {
  const world = await watchedWallet();

  handlersOf(world.a).onBalance(world.wallet, PLENTY, 105, false);

  assert.equal(await lookupsAfterElevenMinutes(world), 1);
});

test("an older report still tells that the feed can't watch all of a wallet's accounts", async () => {
  const world = await watchedWallet();
  handlersOf(world.a).onBalance(world.wallet, PLENTY, 105, true);

  handlersOf(world.b).onBalance(world.wallet, PLENTY, 104, false);

  assert.equal(await lookupsAfterElevenMinutes(world), 1);
});

test("a read after a reconnect that finds tokens the feed can't watch has the wallet read again by age", async () => {
  const world = await watchedWallet();
  world.a.read = async () => ({ amount: PLENTY, slot: 200, covered: false });

  handlersOf(world.a).onClose();
  await world.feed.tick();
  await settled();

  assert.equal(await lookupsAfterElevenMinutes(world), 1);
});

test("a watch confirmed by a connection that has since closed doesn't count", async () => {
  const world = await watchedWallet({ bConfirms: false });
  let confirm: (isConfirmed: boolean) => void = notYet;
  world.a.confirms = new Promise((r) => (confirm = r));
  handlersOf(world.a).onClose();
  await world.feed.tick();
  world.a.open = async () => {
    throw new Error("down");
  };
  handlersOf(world.a).onClose();
  await world.feed.tick();

  confirm(true);
  await settled();

  assert.equal(await lookupsAfterElevenMinutes(world), 1);
});

test("a wallet let go and signed in again doesn't go by the balance from before", async () => {
  const passMs = 12 * 60_000;
  const world = await watchedWallet({ limits: { passMs } });
  world.clock.t = passMs - 5000;
  handlersOf(world.a).onBalance(world.wallet, PLENTY, 105, true);
  world.clock.t = passMs;
  world.holders.sweep();
  await world.feed.tick();
  const { pass } = await signIn(world.holders, world.keypair);
  assert.equal(world.lookups.length, 1);

  assert.equal(await lookupsAfterElevenMinutes({ ...world, pass }), 1);
});

test("a provider failing to open while the other is still being asked doesn't end the wait for its answer", async () => {
  const world = await watchedWallet();
  const { feed, holders, a, b } = world;
  const given: string[] = [];
  const readByAge = holders.readByAge.bind(holders);
  holders.readByAge = (w) => (given.push(w), readByAge(w));
  let confirm: (isConfirmed: boolean) => void = notYet;
  let refuse: (reason: Error) => void = notYet;
  a.confirms = new Promise((r) => (confirm = r));
  b.open = () => new Promise((_, reject) => (refuse = reject));
  handlersOf(a).onClose();
  handlersOf(b).onClose();
  const ticking = feed.tick();
  await settled();

  refuse(new Error("down"));
  await ticking;
  const whileAsked = [...given];
  confirm(true);
  await settled();

  assert.deepEqual([whileAsked, given, await lookupsAfterElevenMinutes(world)], [[], [], 0]);
});

test("a replaced connection that still speaks isn't listened to", async () => {
  const { feed, holders, clock, changes, a, b, wallet, pass } = await watchedWallet();
  const silent = handlersOf(a);
  clock.t = 30_001;
  handlersOf(b).onSlot(200);
  await feed.tick();
  assert.equal(a.opened, 2);

  silent.onBalance(wallet, 0n, 900, true);
  silent.onSlot(900);
  silent.onClose();

  assert.deepEqual([await holders.check(pass), changes, feed.status().lastSlot, feed.status().providers.map((p) => p.up)], [wallet, [], 200, [true, true]]);
});

test("a wallet whose sign-in failed is let go by both providers at the next tick", async () => {
  const { feed, holders, a, b, wallet } = await watchedWallet();
  const other = Keypair.generate();
  const message = holders.prepare({ wallet: other.publicKey.toBase58() }).sign;
  holders.setUnknown(true);
  const signature = Buffer.from(ed25519.sign(Buffer.from(message), other.secretKey.slice(0, 32))).toString("base64");
  await assert.rejects(holders.signIn({ message, signature }), { code: "lookup" });

  await feed.tick();

  assert.deepEqual([holders.watchedWallets(), a.unwatched, b.unwatched], [[wallet], [other.publicKey.toBase58()], [other.publicKey.toBase58()]]);
});
