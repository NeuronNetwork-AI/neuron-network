import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { Holders } from "../../../wallet-gate/index.ts";
import { address, dataDirWith } from "../../tests/fixtures/served.ts";
import { Lending } from "../lending.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const START = Date.parse("2026-12-29T14:00:00.000Z");
const ENOUGH = 100n;
const SITE = "https://neuronnetwork.dev";

function linkedTo(wallets: string[]) {
  const machines = wallets.map(() => address());
  const links = Object.fromEntries(wallets.map((wallet, i) => [machines[i], { wallet, at: 1, letIn: true }]));
  return { "lane-links.json": links, "lane-invited.json": { keys: machines, lastChangeAt: 0 } };
}

function site(t: TestContext, wallets: string[], limits: object = {}) {
  const dataDir = dataDirWith(t, linkedTo(wallets));
  const clock = { t: START };
  const solana = { isDown: false, asked: [] as string[], held: new Map(wallets.map((wallet) => [wallet, ENOUGH])) };
  const said: string[] = [];
  const balance = async (wallet: string) => {
    solana.asked.push(wallet);
    if (solana.isDown) throw new Error("no answer");
    return solana.held.get(wallet) ?? 0n;
  };
  const now = () => clock.t;
  const open = () => {
    const holders = new Holders({ site: SITE, chain: "chain", balance, now, limits });
    const lending = new Lending({ site: SITE, dataDir, chances: 3, verdictsFile: path.join(dataDir, "lender-verdicts.json"), holders, access: { of: () => "gated" }, chain: () => "chain", key: Keypair.generate(), now, log: (line) => said.push(line) });
    return { holders, lending };
  };
  return { dataDir, clock, solana, said, open, ...open() };
}

test("visitors who use up their lookups leave every lender's balance read on time", async (t) => {
  const lenders = [address(), address(), address()];
  const { holders, lending, clock, solana } = site(t, lenders, { lookupsPerMin: 5 });
  for (let i = 0; i < 5; i++) await holders.holding(address(), 0);
  await assert.rejects(holders.holding(address(), 0), { code: "busy" });

  const now = await lending.passing();
  solana.asked.length = 0;
  clock.t += 30 * SECOND;
  await lending.passing();

  assert.deepEqual(now, lenders);
  assert.deepEqual(solana.asked.toSorted(), lenders.toSorted());
});

test("lenders' lookups leave visitors theirs", async (t) => {
  const { holders, lending } = site(t, [address(), address()], { lookupsPerMin: 1, lenderLookupsPerMin: 2 });
  await lending.passing();

  assert.equal((await holders.holding(address(), 0)).ok, false);
});

test("no lender is paused while Solana answers nothing for hours, and the log says once that balances are old", async (t) => {
  const lenders = [address(), address()];
  const { lending, clock, solana, said } = site(t, lenders);
  await lending.passing();
  solana.isDown = true;

  for (let i = 0; i < 6; i++) {
    clock.t += 30 * MINUTE;
    assert.deepEqual(await lending.passing(), lenders);
  }

  assert.deepEqual(lending.status(), { linked: 2, notReadYet: 0, overdue: 2 });
  assert.deepEqual(said, ["lending: 2 linked wallets' balances couldn't be read for over 10 minutes; what was last read stands"]);
  solana.isDown = false;
  clock.t += MINUTE;
  await lending.passing();
  assert.deepEqual([lending.status().overdue, said.at(-1)], [0, "lending: every linked wallet's balance is read again"]);
});

test("a restart while Solana can't be reached tells the node what it was last told", async (t) => {
  const [passing, sold] = [address(), address()];
  const { lending, open, solana } = site(t, [passing, sold]);
  solana.held.set(sold, 0n);
  const before = await lending.passing();
  solana.isDown = true;

  const restarted = open().lending;

  assert.deepEqual([before, await restarted.passing()], [[passing], [passing]]);
  assert.equal(restarted.mine(sold)[0]?.status, "paused by the gate");
});

test("a lender who sells is paused at the next check, and works again at the one after buying back", async (t) => {
  const lender = address();
  const { lending, clock, solana } = site(t, [lender]);
  const next = () => {
    clock.t += 30 * SECOND;
    return lending.passing();
  };
  await next();

  solana.held.set(lender, 0n);
  assert.deepEqual([await next(), lending.mine(lender)[0]?.status], [[], "paused by the gate"]);
  solana.held.set(lender, ENOUGH);

  assert.deepEqual([await next(), lending.mine(lender)[0]?.status], [[lender], "trial"]);
});

test("with more lenders than lookups in a minute, all are read in turn and none is paused", async (t) => {
  const lenders = Array.from({ length: 130 }, address);
  const { lending, clock, solana } = site(t, lenders, { lenderLookupsPerMin: 50 });
  for (let i = 0; i < 5; i++) {
    await lending.passing();
    clock.t += MINUTE;
  }
  assert.equal(new Set(solana.asked).size, 130);
  solana.asked.length = 0;

  for (let i = 0; i < 3; i++) {
    assert.equal((await lending.passing()).length, 130);
    clock.t += MINUTE;
  }

  assert.equal(new Set(solana.asked).size, 130);
});

test("machines moved to new wallets every minute don't keep a paused lender from being read again", async (t) => {
  const [lender, newcomer] = [address(), address()];
  const newWallets = () => Array.from({ length: 10 }, address);
  const { lending, clock, solana, dataDir } = site(t, [lender], { lenderLookupsPerMin: 4 });
  const link = (wallets: string[]) => fs.writeFileSync(path.join(dataDir, "lane-links.json"), JSON.stringify(linkedTo(wallets)["lane-links.json"]));
  solana.held.set(lender, 0n);
  assert.deepEqual(await lending.passing(), []);
  for (const wallet of [lender, newcomer]) solana.held.set(wallet, ENOUGH);

  link([...newWallets(), newcomer, lender]);
  clock.t += MINUTE;
  assert.deepEqual(await lending.passing(), [lender]);
  for (let i = 0; i < 5; i++) {
    link([...newWallets(), newcomer, lender]);
    clock.t += MINUTE;
    await lending.passing();
  }

  assert.deepEqual(await lending.passing(), [newcomer, lender]);
});

test("a wallet never read is not checked yet, and its machine doesn't work until it has been", async (t) => {
  const lender = address();
  const { lending, solana } = site(t, [lender]);
  solana.isDown = true;

  assert.deepEqual([await lending.passing(), lending.mine(lender)[0]?.status], [[], "not checked yet"]);
  assert.deepEqual(lending.status(), { linked: 1, notReadYet: 1, overdue: 0 });
});

test("kept verdicts that can't be read are said in the log, and each balance is read again", async (t) => {
  for (const kept of ["{ cut", "[]", "null"]) {
    const lender = address();
    const { dataDir, open, said } = site(t, [lender]);
    fs.writeFileSync(path.join(dataDir, "lender-verdicts.json"), kept);

    assert.deepEqual(await open().lending.passing(), [lender]);
    assert.match(said.join(), /^lending: .*lender-verdicts\.json can't be read \(.*\): each linked wallet waits until its balance is read$/);
  }
});

test("a wallet with no machine linked any more is forgotten", async (t) => {
  const lender = address();
  const { lending, dataDir } = site(t, [lender]);
  await lending.passing();

  fs.writeFileSync(path.join(dataDir, "lane-links.json"), "{}");
  await lending.passing();

  assert.equal(fs.readFileSync(path.join(dataDir, "lender-verdicts.json"), "utf8"), "{}");
});
