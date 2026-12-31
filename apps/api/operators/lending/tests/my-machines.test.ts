import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { lendersWho } from "../../tests/fixtures/lenders.ts";
import { address, dataDirWith, served } from "../../tests/fixtures/served.ts";
import { passOf, signatureOf } from "../../tests/fixtures/signed-in.ts";
import { Lending } from "../lending.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const MOST_KEPT = 20_000;
const START = Date.parse("2026-12-29T14:00:00.000Z");
const [MINE, THEIRS] = [address(), address()];
const NOT_SIGNED_IN = { error: "sign-in", message: "Sign in with your wallet to see its machines." };

async function lendingSite(t: TestContext, { holdsEnough = true } = {}) {
  const [lender, other, stranger] = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const linkedTo = (wallet: Keypair) => ({ wallet: wallet.publicKey.toBase58(), at: 1, letIn: true });
  const dataDir = dataDirWith(t, {
    "lane-links.json": { [MINE]: linkedTo(lender), [THEIRS]: linkedTo(other) },
    "lane-invited.json": { keys: [MINE, THEIRS], lastChangeAt: 0 },
  });
  const clock = { t: START };
  const passesFile = path.join(dataDir, "machine-passes.json");
  const open = () => new Lending({ site: "https://neuronnetwork.dev", dataDir, chances: 3, passesFile, holders: lendersWho(() => holdsEnough), access: { of: () => "gated" }, chain: () => "chain", key: Keypair.generate(), now: () => clock.t });
  const lending = open();
  const { ask } = await served(t, { lending });
  const post = (name: string, body: object) => ask("POST", `/feed/operators/${name}`, { body: JSON.stringify(body) });
  return { lender, other, stranger, clock, passesFile, open, lending, post };
}

const keysIn = ({ machines }: { machines: { key: string }[] }) => machines.map(({ key }) => key);

test("a wallet that signs in sees its own machines and never another's, whatever it asks for", async (t) => {
  const { lender, other, post } = await lendingSite(t);
  const wallet = lender.publicKey.toBase58();

  const { body: words } = await post("sign-in", { wallet });
  const { body: signedIn } = await post("sign-in", { message: words.sign, signature: signatureOf(lender, words.sign) });
  const { status, body } = await post("mine", { pass: signedIn.pass, wallet: other.publicKey.toBase58() });

  assert.deepEqual([signedIn.wallet, signedIn.until], [wallet, START + DAY]);
  assert.match(words.sign, /\n\nSee my machines\. /);
  assert.deepEqual([status, keysIn(body)], [200, [MINE]]);
});

test("without a sign-in the answer is the same for a wallet with machines, one without and no wallet", async (t) => {
  const { lender, stranger, post } = await lendingSite(t);

  for (const asked of [{ wallet: lender.publicKey.toBase58() }, { wallet: stranger.publicKey.toBase58() }, {}, { pass: "guess" }, { pass: 7 }]) {
    const { status, body } = await post("mine", asked);
    assert.deepEqual([status, body], [401, NOT_SIGNED_IN], JSON.stringify(asked));
  }
});

test("a wallet that no longer holds enough can still sign in, and sees that its machines are paused", async (t) => {
  const { lender, lending, post } = await lendingSite(t, { holdsEnough: false });

  await lending.passing();
  const { body } = await post("mine", { pass: passOf(lending, lender) });

  assert.deepEqual(body.machines, [{ key: MINE, status: "paused by the gate", written: 0, wrong: 0, software: null, old: false }]);
});

test("a sign-in lasts a day", async (t) => {
  const { lender, clock, lending, post } = await lendingSite(t);
  const pass = passOf(lending, lender);

  clock.t += DAY - 1;
  const last = await post("mine", { pass });
  clock.t += 1;
  const late = await post("mine", { pass });

  assert.deepEqual([last.status, late.status], [200, 401]);
});

test("signing out ends the wallet's sign-ins everywhere, and nobody else's", async (t) => {
  const { lender, other, lending, post } = await lendingSite(t);
  const [here, elsewhere, theirs] = [passOf(lending, lender), passOf(lending, lender), passOf(lending, other)];

  const { status, body } = await post("sign-out", { pass: here });

  assert.deepEqual([status, body], [200, { signedOut: true }]);
  const after = await Promise.all([here, elsewhere, theirs].map((pass) => post("mine", { pass })));
  assert.deepEqual(after.map((answer) => answer.status), [401, 401, 200]);
  assert.deepEqual((await post("sign-out", { pass: "guess" })).body, { signedOut: true });
});

test("a restart keeps a sign-in, and the file it is kept in opens nothing", async (t) => {
  const { lender, clock, passesFile, open, lending } = await lendingSite(t);
  const pass = passOf(lending, lender);

  clock.t += MINUTE;
  const restarted = open();

  assert.equal(restarted.signIns.walletOf(pass), lender.publicKey.toBase58());
  assert.equal(fs.readFileSync(passesFile, "utf8").includes(pass), false);
});

test("when as many sign-ins are kept as there is room for, a stranger's takes another stranger's place and not a lender's", async (t) => {
  const { lender, stranger, clock, passesFile, open, lending } = await lendingSite(t);
  const pass = passOf(lending, lender);
  const strangers = Array.from({ length: MOST_KEPT - 1 }, (_, at) => [`stranger ${at}`, { wallet: "a stranger", until: clock.t + DAY }]);
  fs.writeFileSync(passesFile, JSON.stringify([...JSON.parse(fs.readFileSync(passesFile, "utf8")), ...strangers]));
  const full = open();

  passOf(full, stranger);

  assert.equal(full.signIns.walletOf(pass), lender.publicKey.toBase58());
  assert.equal(JSON.parse(fs.readFileSync(passesFile, "utf8")).length, MOST_KEPT);
});

test("a restart doesn't bring back a sign-in that was signed out", async (t) => {
  const { lender, open, lending, post } = await lendingSite(t);
  const pass = passOf(lending, lender);

  await post("sign-out", { pass });

  assert.equal(open().signIns.walletOf(pass), null);
});

test("words signed to link a machine, or as a holder, don't show a wallet's machines", async (t) => {
  const { lender, post } = await lendingSite(t);
  const wallet = lender.publicKey.toBase58();
  const { body: link } = await post("link", { wallet, machine: MINE });
  const forHolders = link.sign.replace(/^Link machine .*$/m, "Sign in as a NEURON holder. This shows that the wallet is yours. Signing costs nothing and moves no funds.");

  for (const message of [link.sign, forHolders]) {
    const { status, body } = await post("sign-in", { message, signature: signatureOf(lender, message) });
    assert.deepEqual([status, body.error], [400, "action"]);
  }
});
