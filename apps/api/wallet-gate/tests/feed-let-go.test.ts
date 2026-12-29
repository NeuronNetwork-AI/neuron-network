import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { BalanceFeed } from "../balance-feed.ts";
import { PLENTY, fakeProvider, handlersOf } from "./fake-provider.ts";
import { CHAIN, DAY, MINUTE, START, notYet, signIn } from "./holders-bench.ts";
import { Holders } from "../index.ts";

async function setup() {
  const clock = { t: START };
  const solana = { amount: PLENTY, asked: 0 };
  const changes: boolean[] = [];
  const [a, b] = [fakeProvider("a"), fakeProvider("b")];
  let feed: BalanceFeed;
  const balance = async () => {
    solana.asked += 1;
    return solana.amount;
  };
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => clock.t, balance, onWatch: (wallet) => feed.watch(wallet), onChange: (_wallet, ok) => changes.push(ok) });
  feed = new BalanceFeed({ providers: [a, b], holders, now: () => clock.t });
  await feed.start();
  return { a, b, changes, clock, feed, holders, solana };
}

type Gate = Awaited<ReturnType<typeof setup>>;

function bothTellBlocks({ a, b }: Pick<Gate, "a" | "b">) {
  handlersOf(a).onSlot(100);
  handlersOf(b).onSlot(100);
}

async function bothClose({ a, b, feed }: Pick<Gate, "a" | "b" | "feed">) {
  handlersOf(a).onClose();
  handlersOf(b).onClose();
  await feed.tick();
}

test("a wallet that was let go, and that no provider takes when it signs in again, is read again while its pass is used", async () => {
  const gate = await setup();
  const { a, b, clock, feed, holders, solana } = gate;
  const keypair = Keypair.generate();
  await signIn(holders, keypair);
  clock.t += DAY;
  bothTellBlocks(gate);
  holders.sweep();
  await feed.tick();
  holders.sweep();
  a.confirms = false;
  b.confirms = false;
  const { pass } = await signIn(holders, keypair);

  solana.amount = 0n;
  clock.t += 10 * MINUTE;

  await assert.rejects(holders.check(pass), { code: "none" });
});

test("a wallet still signing in is not let go", async () => {
  const { a, changes, feed, holders } = await setup();
  const keypair = Keypair.generate();
  let confirm: (isConfirmed: boolean) => void = notYet;
  a.confirms = new Promise((resolve) => (confirm = resolve));
  const signingIn = signIn(holders, keypair);
  await feed.tick();
  confirm(true);
  await signingIn;

  handlersOf(a).onBalance(keypair.publicKey.toBase58(), 0n, 200);

  assert.deepEqual(a.unwatched, []);
  assert.deepEqual(changes, [false]);
});

test("a sale made while a provider was away is told when it is back, before it takes the wallet again", async () => {
  const { a, changes, feed, holders } = await setup();
  await signIn(holders);
  a.confirms = false;
  a.read = async () => ({ amount: 0n, slot: 200 });
  handlersOf(a).onClose();

  await feed.tick();

  assert.deepEqual(changes, [false]);
});

test("a wallet with a pass is still read after an outage once the unused ones were dropped", async () => {
  const gate = await setup();
  const { changes, holders, solana } = gate;
  await signIn(holders);
  holders.sweep();
  gate.a.read = async () => Promise.reject(new Error("behind"));
  gate.b.read = gate.a.read;
  solana.amount = 0n;

  await bothClose(gate);

  assert.deepEqual(changes, [false]);
});

test("a wallet whose pass ran out is not read after an outage", async () => {
  const gate = await setup();
  const { clock, holders, solana } = gate;
  await signIn(holders);
  clock.t += DAY;
  holders.sweep();
  solana.asked = 0;

  await bothClose(gate);

  assert.equal(solana.asked, 0);
});
