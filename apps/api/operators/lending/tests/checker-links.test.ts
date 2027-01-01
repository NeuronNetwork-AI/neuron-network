import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { address, dataDirWith, reportsFrom, served } from "../../tests/fixtures/served.ts";
import { joining, machineRows } from "../machines.ts";

const [LONG_AGO, TODAY, NEVER, WRITES] = [address(), address(), address(), address()];
const WALLET = address();
const DAY_SECS = 86_400;
const nowSecs = (): number => Math.floor(Date.now() / 1000);
const linkAt = (at: number) => ({ wallet: WALLET, at, letIn: false });

const checkers = (...keys: string[]) =>
  reportsFrom({ file: () => null, take: async () => ({}), list: () => keys.map((key) => ({ key })), pending: () => [], info: () => ({ operators: keys.length, active: 0, reports: 0 }) });

async function listed(t: TestContext, lists: boolean) {
  const links = { [LONG_AGO]: linkAt(nowSecs() - 2 * DAY_SECS), [TODAY]: linkAt(nowSecs()) };
  const dataDir = dataDirWith(t, { "lane-links.json": links });
  const { ask } = await served(t, { reports: checkers(LONG_AGO, TODAY, NEVER), lists: lists ? { dataDir, first: [], chances: 3 } : null });
  const { body } = await ask("GET", "/feed/operators/list");
  return body;
}

test("a machine that checks is shown as linked from the day after a wallet linked it", async (t) => {
  const body = await listed(t, true);

  const linked = Object.fromEntries(body.list.map(({ key, linked }: { key: string; linked: boolean }) => [key, linked]));
  assert.deepEqual(linked, { [LONG_AGO]: true, [TODAY]: false, [NEVER]: false });
});

test("a linked machine that only checks isn't listed as a machine joining to write", async (t) => {
  const body = await listed(t, true);

  assert.deepEqual(body.pending, []);
});

test("where machines aren't linked, whether one that checks is linked isn't said", async (t) => {
  const body = await listed(t, false);

  assert.deepEqual(body.list.map(({ linked }: { linked: null }) => linked), [null, null, null]);
});

test("a linked machine that checks and asked to join is joining to write", (t) => {
  const dataDir = dataDirWith(t, { "lane-links.json": { [WRITES]: linkAt(nowSecs()) }, "lane-requests.json": { [WRITES]: nowSecs() } });

  const found = joining({ dataDir, first: [], checkers: new Set([WRITES]) });

  assert.deepEqual(found.map(({ key, step }) => [key, step]), [[WRITES, "linked"]]);
});

test("among a wallet's machines, one that only checks is shown checking the chain", () => {
  const links = new Map([LONG_AGO, WRITES, NEVER].map((key) => [key, { wallet: WALLET, letIn: true }]));
  const standing = { [WRITES]: { written: 3, wrong: 0 } };
  const rows = machineRows({ links, invited: [LONG_AGO, WRITES], requests: [], standing, chances: 3, passes: true, wallet: WALLET, checkers: new Set([LONG_AGO, WRITES]) });

  assert.deepEqual(rows.map(({ key, status }) => [key, status]), [[LONG_AGO, "checking the chain"], [WRITES, "trial"], [NEVER, "removed"]]);
});
