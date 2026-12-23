import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { joining } from "../machines.ts";
import { Operators } from "../../reports/operators.ts";
import type { Limits, PendingChecker } from "../../reports/operators.ts";
import { HEADING } from "../../reports/report.ts";

const KEY = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const OTHER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const WALLET = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB";
const NOON_SECS = 1796990400;
const FOURTEEN_DAYS = 1_209_600;
const linked = { wallet: WALLET, at: NOON_SECS, letIn: false };

function dataDir(t: TestContext, files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "joining-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  return dir;
}
const steps = (dir: string, first: string[] = []) => joining({ dataDir: dir, first, now: NOON_SECS }).map((m) => [m.key, m.step]);

test("a machine that asked to join and was then linked is joining once, as linked", (t) => {
  const dir = dataDir(t, { "lane-links.json": { [KEY]: linked }, "lane-requests.json": { [KEY]: NOON_SECS } });

  assert.deepEqual(steps(dir), [[KEY, "linked"]]);
});

test("a linked machine the service started with on its list isn't joining", (t) => {
  const dir = dataDir(t, { "lane-links.json": { [KEY]: linked, [OTHER]: linked } });

  assert.deepEqual(steps(dir, [KEY]), [[OTHER, "linked"]]);
});

test("a machine whose request to join ran out isn't joining", (t) => {
  const dir = dataDir(t, { "lane-requests.json": { [KEY]: NOON_SECS - FOURTEEN_DAYS - 1, [OTHER]: NOON_SECS - FOURTEEN_DAYS } });

  assert.deepEqual(steps(dir), [[OTHER, "asked"]]);
});

test("a linked machine that was let in and then taken off the list isn't joining", (t) => {
  const dir = dataDir(t, { "lane-links.json": { [KEY]: { ...linked, letIn: true }, [OTHER]: linked } });

  assert.deepEqual(steps(dir), [[OTHER, "linked"]]);
});

test("with no machine linked or asking, nobody is joining", (t) => {
  assert.deepEqual(steps(dataDir(t, {})), []);
});

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const MINUTE = 60_000;
const NOON = NOON_SECS * 1000;

type Said = { genesis?: string; agrees?: boolean | null };

function reportLine(key: string, minute: number, { genesis = CHAIN, agrees = true, ...over }: Said = {}) {
  const body = { v: 1, genesis, key, slot: 1200, blockhash: WALLET, stateRoot: "ab".repeat(32), since: NOON_SECS, from: 1000, checked: 200, software: "neuron-node 0.1.0", at: NOON_SECS + minute * 60, ...over };
  return { type: "report", signature: `${key}${minute}`, at: new Date(NOON + minute * MINUTE).toISOString(), agrees, message: `${HEADING}\n${JSON.stringify(body)}` };
}

function nodesJoining(lines: ReturnType<typeof reportLine>[], { at = 0, limits = {} }: { at?: number; limits?: Partial<Limits> } = {}): PendingChecker[] {
  const operators = new Operators({ chain: CHAIN, limits, now: () => NOON + at } as ConstructorParameters<typeof Operators>[0]);
  for (const line of lines) operators.addLogged(line);
  return operators.pending();
}
const keysOf = (nodes: PendingChecker[]) => nodes.map((n) => n.key);

test("a node on its way in is still joining after the service restarts, with when it first reported", () => {
  assert.deepEqual(nodesJoining([reportLine(KEY, 0), reportLine(KEY, 10)], { at: 10 * MINUTE }), [
    { key: KEY, job: "checks", since: "2026-12-11T12:00:00.000Z", matched: 2, needs: 3 },
  ]);
});

test("a node that reported a block we no longer hold is joining with none matched", () => {
  assert.equal(nodesJoining([reportLine(KEY, 0, { agrees: null })])[0]?.matched, 0);
});

test("a node whose report didn't match ours isn't shown as joining, even after one that did", () => {
  assert.deepEqual(nodesJoining([reportLine(KEY, 0), reportLine(KEY, 10, { agrees: false })], { at: 10 * MINUTE }), []);
});

test("a node that reports for another chain isn't joining this one", () => {
  assert.deepEqual(nodesJoining([reportLine(KEY, 0, { genesis: OTHER })]), []);
});

test("a node is joining until thirty minutes after its last report", () => {
  const lines = [reportLine(KEY, 0)];

  assert.deepEqual([keysOf(nodesJoining(lines, { at: 30 * MINUTE - 1 })), keysOf(nodesJoining(lines, { at: 30 * MINUTE }))], [[KEY], []]);
});

test("the node that has waited longest comes first, and the list of them stops at the most the page is given", () => {
  const lines = [reportLine(KEY, 5), reportLine(OTHER, 1), reportLine(WALLET, 3)];

  assert.deepEqual(keysOf(nodesJoining(lines, { at: 5 * MINUTE, limits: { listMax: 2 } })), [OTHER, WALLET]);
});
