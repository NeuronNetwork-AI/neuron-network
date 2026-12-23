import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { HEADING } from "../report.ts";
import { openReports } from "../../index.ts";
import type { LoggedReport } from "../operators.ts";
import type { OperatorError } from "../refusals.ts";
import type { ReportsLog, ReportsSources } from "../reports-log.ts";

const address = () => Keypair.generate().publicKey.toBase58();
const CHAIN = address();
const BLOCKHASH = address();
const STATE_ROOT = "ab".repeat(32);
const TIP = 5000;

function signedReport(machine: Keypair, slot: number, genesis = CHAIN) {
  const body = { v: 1, genesis, key: machine.publicKey.toBase58(), slot, blockhash: BLOCKHASH, stateRoot: STATE_ROOT, since: 1797000000, from: 4000, checked: slot - 4000, software: "neuron-node 0.1.0", at: Math.floor(Date.now() / 1000) };
  const message = `${HEADING}\n${JSON.stringify(body)}`;
  const signature = Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), machine.secretKey.slice(0, 32))).toString("base64");
  return { message, signature };
}

type Given = { log?: Partial<ReportsLog>; logged?: ReportsSources["logged"]; maxBytes?: number };

async function opened(t: TestContext, { log = {}, logged = () => {}, maxBytes = 1000 }: Given = {}) {
  const asked: unknown[] = [];
  const node = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const { method, params } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    asked.push([method, params]);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ result: method === "getSlot" ? TIP : { blockhash: BLOCKHASH, neuron: { stateRoot: STATE_ROOT } } }));
  });
  await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
  const stop = () => {
    node.close();
    node.closeAllConnections();
  };
  t.after(stop);
  const saved: LoggedReport[] = [];
  const kept = { bytes: 0, add: (entry: LoggedReport) => saved.push(entry) > 0, info: () => ({ entries: saved.length }), ...log } as unknown as ReportsLog;
  const nodeAt = `http://127.0.0.1:${(node.address() as AddressInfo).port}`;
  const reports = openReports({ log: kept, logged, file: "operators.jsonl", maxBytes, oddAfter: 3, chain: CHAIN, nodeUrl: () => nodeAt });
  return { reports, saved, asked, stop };
}

const refusedAs = (code: string, status: number) => (e: OperatorError) => e.code === code && e.status === status;

test("a report that matches the node's block is saved, and its machine shows as joining", async (t) => {
  const { reports, saved, asked } = await opened(t);
  const machine = Keypair.generate();
  const answer = await reports.take(signedReport(machine, 4980), "1.1.1.1");
  assert.equal(answer.ok, true);
  assert.equal(answer.agrees, true);
  assert.equal(saved[0]?.key, machine.publicKey.toBase58());
  assert.deepEqual(reports.pending().map((p) => p.key), [machine.publicKey.toBase58()]);
  assert.deepEqual(asked, [["getSlot", []], ["getBlock", [4980, { transactionDetails: "none", rewards: false }]]]);
});

test("a full log takes no report, up to the byte", async (t) => {
  const full = await opened(t, { log: { bytes: 1000 } });
  await assert.rejects(full.reports.take(signedReport(Keypair.generate(), 4980), "1.1.1.1"), refusedAs("log", 503));
  const room = await opened(t, { log: { bytes: 999 } });
  assert.equal((await room.reports.take(signedReport(Keypair.generate(), 4980), "1.1.1.1")).ok, true);
});

test("a report that couldn't be saved is turned down and not counted", async (t) => {
  const { reports } = await opened(t, { log: { add: () => false } });
  await assert.rejects(reports.take(signedReport(Keypair.generate(), 4980), "1.1.1.1"), refusedAs("down", 503));
  assert.deepEqual(reports.pending(), []);
});

test("a node that doesn't answer turns a report down for now", async (t) => {
  const { reports, stop } = await opened(t);
  stop();
  await assert.rejects(reports.take(signedReport(Keypair.generate(), 4980), "1.1.1.1"), refusedAs("down", 503));
});

test("after a new chain starts, only reports for that chain are taken", async (t) => {
  const { reports } = await opened(t);
  const next = address();
  reports.reset(next);
  await assert.rejects(reports.take(signedReport(Keypair.generate(), 4980), "1.1.1.1"), (e: OperatorError) => e.code === "chain");
  assert.equal((await reports.take(signedReport(Keypair.generate(), 4980, next), "1.1.1.1")).ok, true);
});

test("reports already in the log count from the start", async (t) => {
  const machine = Keypair.generate();
  const entry = { type: "report", at: new Date().toISOString(), agrees: true, ...signedReport(machine, 4980) };
  const { reports } = await opened(t, { logged: (add) => add(entry) });
  assert.deepEqual(reports.pending().map((p) => p.key), [machine.publicKey.toBase58()]);
  await assert.rejects(reports.take(entry, "1.1.1.1"), (e: OperatorError) => e.code === "again");
});

test("the server's status holds the counts and the log's own record", async (t) => {
  const { reports } = await opened(t);
  assert.deepEqual(reports.info(), { operators: 0, active: 0, reports: 0, record: { entries: 0 } });
});
