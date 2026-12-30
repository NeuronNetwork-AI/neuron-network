import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { Holders } from "../index.ts";

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const sign = (kp: Keypair, message: string) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");

function setup(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-passes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "holder-passes.json");
  const clock = { t: Date.parse("2026-12-18T12:00:00.000Z") };
  const said: string[] = [];
  const start = (passesFile = file) => new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => clock.t, limits: { passMs: 60_000 }, balance: async () => 1n, passesFile, log: (m) => said.push(m) });
  return { dir, file, clock, said, start };
}

async function signIn(holders: Holders) {
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  const message = holders.prepare({ wallet }).sign;
  const { pass } = await holders.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  return { pass, wallet };
}

const kept = (file: string): unknown[] => JSON.parse(fs.readFileSync(file, "utf8"));

test("a pass stands in the last moment before it runs out, after a restart", async (t) => {
  const { clock, start } = setup(t);
  const { pass, wallet } = await signIn(start());
  clock.t += 59_999;

  assert.equal(await start().check(pass), wallet);
});

test("a pass that runs out exactly now is not taken back after a restart", async (t) => {
  const { clock, start } = setup(t);
  await signIn(start());
  clock.t += 60_000;

  assert.equal(start().info().passes, 0);
});

test("a pass that runs out exactly now is refused", async (t) => {
  const { clock, start } = setup(t);
  const holders = start();
  const { pass } = await signIn(holders);
  clock.t += 60_000;

  await assert.rejects(holders.check(pass), { code: "pass" });
});

test("sweeping away a pass that ran out takes it out of the kept file", async (t) => {
  const { file, clock, start } = setup(t);
  const holders = start();
  await signIn(holders);
  assert.equal(kept(file).length, 1);
  clock.t += 60_000;

  holders.sweep();

  assert.deepEqual(kept(file), []);
});

test("broken entries in the kept file are left out, and the good pass still stands", async (t) => {
  const { file, said, start } = setup(t);
  const { pass, wallet } = await signIn(start());
  const until = Date.parse("2026-12-19T00:00:00.000Z");
  const broken = [["no-holder", null], ["no-wallet", { until }], ["number-wallet", { wallet: 7, until }], ["no-end", { wallet }], [7, { wallet, until }]];
  fs.writeFileSync(file, JSON.stringify([...broken, ...kept(file)]));

  const restarted = start();

  assert.equal(restarted.info().passes, 1);
  assert.equal(await restarted.check(pass), wallet);
  assert.deepEqual(said, []);
});

test("a kept file that isn't a list starts with no passes and says so", (t) => {
  const { file, said, start } = setup(t);
  fs.writeFileSync(file, '{"a":1}');

  const holders = start();

  assert.equal(holders.info().passes, 0);
  assert.match(said.join("\n"), /the passes kept in .*holder-passes\.json couldn't be read/);
});

test("a wallet still gets its pass when the passes can't be written down, and the log says so", async (t) => {
  const { dir, said, start } = setup(t);
  const holders = start(path.join(dir, "gone", "holder-passes.json"));

  const { pass, wallet } = await signIn(holders);

  assert.equal(await holders.check(pass), wallet);
  assert.match(said.join("\n"), /the passes couldn't be kept in .*holder-passes\.json/);
});
