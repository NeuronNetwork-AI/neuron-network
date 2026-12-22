"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { Holders } = require("./holders.cjs");
const { BalanceFeed, wsProvider } = require("./watch.cjs");
const { failsUntilFixed } = require("../tests/fails-until-fixed.cjs");

const PLENTY = 1_000_000_000_000n;

function fakeProvider(name) {
  const p = {
    name,
    opened: 0,
    watched: [],
    unwatched: [],
    reads: [],
    confirms: true,
    read: async () => ({ amount: PLENTY, slot: 100 }),
    async open(handlers) {
      p.opened += 1;
      p.handlers = handlers;
      return {
        watch: async (wallet) => (p.watched.push(wallet), p.confirms),
        unwatch: (wallet) => p.unwatched.push(wallet),
        read: (wallet, minSlot) => (p.reads.push([wallet, minSlot]), p.read()),
        close: () => {},
      };
    },
  };
  return p;
}

async function signIn(holders) {
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const message = holders.prepare({ wallet });
  const signature = Buffer.from(ed25519.sign(Buffer.from(message), keypair.secretKey.slice(0, 32))).toString("base64");
  const { pass } = await holders.signIn({ message, signature }, "1.1.1.1");
  return { wallet, pass };
}

async function watchedWallet() {
  const clock = { t: 0 };
  const changes = [];
  const lookups = [];
  const providers = [fakeProvider("a"), fakeProvider("b")];
  let feed;
  const holders = new Holders({
    chain: () => "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B",
    now: () => clock.t,
    balance: async (wallet) => (lookups.push(wallet), PLENTY),
    onWatch: (wallet) => feed.watch(wallet),
    onChange: (wallet, ok) => changes.push(ok),
  });
  feed = new BalanceFeed({ providers, holders, now: () => clock.t, staleMs: 30_000 });
  await feed.start();
  const { wallet, pass } = await signIn(holders);
  const [a, b] = providers;
  return { feed, holders, clock, changes, lookups, wallet, pass, a, b };
}

test("both providers telling the same change say it once", async () => {
  const { a, b, wallet, changes } = await watchedWallet();

  a.handlers.onBalance(wallet, 0n, 105);
  b.handlers.onBalance(wallet, 0n, 105);

  assert.deepEqual(changes, [false]);
});

test("a change told while the read after a reconnect is under way isn't undone by that read", async () => {
  const { feed, holders, a, b, wallet } = await watchedWallet();
  let answer;
  let asked;
  const reading = new Promise((r) => (asked = r));
  a.read = () => new Promise((r) => ((answer = r), asked()));
  a.handlers.onClose();
  const ticking = feed.tick();
  await reading;

  b.handlers.onBalance(wallet, 0n, 320);
  answer({ amount: PLENTY, slot: 310 });
  await ticking;

  assert.equal(holders.passing(wallet), false);
});

test("a read that fails after a reconnect is made again at the next tick", async () => {
  const { feed, holders, a, wallet } = await watchedWallet();
  a.read = async () => {
    throw new Error("behind");
  };
  a.handlers.onClose();
  await feed.tick();
  const before = holders.passing(wallet);

  a.read = async () => ({ amount: 0n, slot: 400 });
  await feed.tick();

  assert.deepEqual([before, holders.passing(wallet)], [true, false]);
});

test("a change whose balance couldn't be read is read at the next tick", async () => {
  const { feed, holders, a, wallet } = await watchedWallet();
  a.read = async () => ({ amount: 0n, slot: 400 });

  a.handlers.onMiss(wallet);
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
  const feed = new BalanceFeed({ providers: [fakeProvider("a"), fakeProvider("a")], holders: {} });

  await assert.rejects(feed.start(), /two different Solana providers, and has 1/);
});

const unheard = "watch.cjs connect() ignores whether the watch was confirmed after a reconnect, so the balance is never read again";
test("a wallet no provider confirms after a reconnect is read again by age", failsUntilFixed(unheard, async () => {
  const { feed, holders, clock, lookups, pass, a, b } = await watchedWallet();
  a.confirms = false;
  b.confirms = false;
  a.handlers.onClose();
  b.handlers.onClose();
  await feed.tick();
  const before = lookups.length;

  clock.t = 11 * 60_000;
  await holders.check(pass);

  assert.equal(lookups.length, before + 1);
}));

function socketThat(behave) {
  return class {
    constructor() {
      socketThat.last = this;
      setImmediate(() => behave(this));
    }
    send() {}
    close() {
      this.closed = true;
    }
  };
}
const provider = (WebSocketImpl, openMs) => wsProvider({ name: "x", rpc: "http://rpc.invalid", ws: "ws://ws.invalid", mint: "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump", WebSocketImpl, openMs, answerMs: 20 });

test("a websocket that never opens is given up on and closed", async () => {
  const opening = provider(socketThat(() => {}), 10).open({});

  await assert.rejects(opening, /no answer/);

  assert.equal(socketThat.last.closed, true);
});

test("a websocket that fails to connect is reported", async () => {
  const opening = provider(socketThat((s) => s.onerror())).open({});

  await assert.rejects(opening, /couldn't connect/);
});

test("a message that isn't JSON is passed over and the next one is still read", async () => {
  const slots = [];
  await provider(socketThat((s) => s.onopen())).open({ onSlot: (slot) => slots.push(slot) });

  socketThat.last.onmessage({ data: "<html>busy</html>" });
  socketThat.last.onmessage({ data: JSON.stringify({ method: "slotNotification", params: { result: { slot: 9 } } }) });

  assert.deepEqual(slots, [9]);
});
