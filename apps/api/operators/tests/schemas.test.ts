import { Keypair } from "@solana/web3.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { createApi, documentOf } from "../../contract/index.ts";
import { Lending, operatorsRoutes } from "../index.ts";
import type { OperatorsParts } from "../index.ts";
import { REFUSALS } from "../reports/refusals.ts";
import { at, CHAIN, keeping, machine, takes } from "../reports/tests/a-chain.ts";
import { OperatorsList, ReportAnswers, ReportPosted, Status, TakenReport, WalletMachines } from "../schemas.ts";
import { WordsToSign } from "../../signatures/index.ts";
import { lendersWho } from "./fixtures/lenders.ts";
import { passOf } from "./fixtures/signed-in.ts";

const MODEL = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB";
const address = () => Keypair.generate().publicKey.toBase58();
const LENDER = Keypair.generate();
const WALLET = LENDER.publicKey.toBase58();
const [WRITING, SHARED, LINKED, ASKED] = [address(), address(), address(), address()];
const KEPT_BY_THE_NODE = {
  "lane-operators.json": { [WRITING]: { written: 120, late: 2, wrong: 1, behind: 0 } },
  "lane-invited.json": { keys: [SHARED, WRITING], at: 5 },
  "lane-requests.json": { [ASKED]: Math.floor(Date.now() / 1000) },
  "lane-cards.json": { [WRITING]: 2, [SHARED]: { cards: 1, cardBytes: 25_769_803_776, shared: true } },
  "lane-links.json": { [WRITING]: { wallet: WALLET, at: 5, letIn: true }, [LINKED]: { wallet: WALLET, at: 1_797_000_000, letIn: false } },
};

async function listening(t: TestContext, handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function reportsOfEveryKind(t: TestContext) {
  const { reports, until } = await keeping(t);
  const [odd, picking, stopped, wrong] = [machine(), machine(), machine(), machine()];
  await takes(reports, odd.daily("2026-12-28"), stopped.daily("2026-12-28"), wrong.daily("2026-12-28"));
  await takes(reports, picking.daily("2026-12-28", { solana: 3887, answers: { mode: "picked", from: 1100, seen: 81200, run: 4060, taken: 3, recorded: [MODEL] } }));
  await until("2026-12-29T09:00");
  await takes(reports, odd.differing("2026-12-29", 3700), wrong.differing("2026-12-29", 4080), stopped.daily("2026-12-29", { fault: { reason: "no-card", model: MODEL } }));
  await reports.take(machine().daily("2026-12-29"), "8.8.8.8");
  await until("2026-12-30T09:00");
  await reports.take(machine().daily("2026-12-30"), "8.8.8.8");
  return reports;
}

async function everythingOpen(t: TestContext): Promise<OperatorsParts> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-operators-schemas-"));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  for (const [name, kept] of Object.entries(KEPT_BY_THE_NODE)) fs.writeFileSync(path.join(dataDir, name), JSON.stringify(kept));
  const reports = await reportsOfEveryKind(t);
  const lending = new Lending({ site: "https://neuronnetwork.dev", dataDir, chances: 3, holders: lendersWho(() => true), access: { of: () => "gated" }, chain: () => CHAIN, key: Keypair.generate() });
  await lending.passing();
  return { allowed: () => true, nodeUrl: () => "http://127.0.0.1:1", lane: true, lists: { dataDir, first: [], chances: 3 }, startedAt: Date.now(), lastAsked: null, reports, lending };
}

async function asking(t: TestContext, given?: OperatorsParts) {
  const parts = given ?? (await everythingOpen(t));
  const api = createApi({ features: [operatorsRoutes(parts)], log: () => {} });
  await api.ready();
  const url = await listening(t, (req, res) => api.answer(req, res));
  return async (at: string, body?: object): Promise<unknown> => (await fetch(url + at, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
}

test("contract and answers agree on the list, with every kind of checker, writer and machine joining", async (t) => {
  const ask = await asking(t);

  const { list, writers, pending } = OperatorsList.parse(await ask("/feed/operators/list"));

  assert.deepEqual([list.length, writers?.length, pending.length], [5, 2, 3]);
  assert.deepEqual([new Set(list.map(({ verdict }) => verdict?.kind)), list.filter(({ fault }) => fault).length], [new Set([undefined, "odd", "alone"]), 1]);
});

test("contract and answers agree on a report that is taken, and on one that is refused", async (t) => {
  const ask = await asking(t);
  const report = machine().daily("2026-12-30");

  assert.ok(ReportPosted.safeParse(report).success);
  assert.equal(TakenReport.parse(await ask("/feed/operators", report)).agrees, true);
  assert.equal(ReportAnswers[400].parse(await ask("/feed/operators", machine().daily("2026-12-30", { slot: 4200 }))).error, "day");
});

test("contract and answers agree on where a machine stands, a link and a wallet's machines", async (t) => {
  const parts = await everythingOpen(t);
  const ask = await asking(t, parts);
  assert.ok(parts.lending);

  assert.equal(Status.parse(await ask(`/feed/operators/status?key=${ASKED}`)).state, "waiting");
  assert.match(WordsToSign.parse(await ask("/feed/operators/link", { wallet: WALLET, machine: LINKED })).sign, new RegExp(LINKED));
  assert.deepEqual(WalletMachines.parse(await ask("/feed/operators/mine", { pass: passOf(parts.lending, LENDER) })).machines.map(({ status }) => status), ["working", "waiting for its card check"]);
});

test("catalogue and contract hold the same refusals of a report, each under its own status", () => {
  const inContract = ([400, 429, 503] as const).flatMap((status) => ReportAnswers[status].shape.error.options.map((code) => `${status} ${code}`));
  const inCatalogue = Object.entries(REFUSALS).map(([code, { status }]) => `${status} ${code}`);

  assert.deepEqual(new Set(inContract), new Set([...inCatalogue, "400 body", "429 rate"]));
});

test("the contract lists every address that operators' programs and pages ask", async (t) => {
  const { paths } = (await documentOf([operatorsRoutes(await everythingOpen(t))])) as { paths: Record<string, object> };

  assert.deepEqual(
    Object.entries(paths).flatMap(([at, methods]) => Object.keys(methods).map((method) => `${method} ${at}`)).sort(),
    [
      "get /feed/operators",
      "get /feed/operators/cards",
      "get /feed/operators/list",
      "get /feed/operators/status",
      "get /sync",
      "get /sync/blocks",
      "get /sync/check/{model}",
      "get /sync/file/{kind}/{name}",
      "get /sync/genesis.json",
      "get /sync/snapshot/{slot}",
      "post /feed/operators",
      "post /feed/operators/link",
      "post /feed/operators/mine",
      "post /feed/operators/sign-in",
      "post /feed/operators/sign-out",
      "post /sync/work/answers",
      "post /sync/work/cards",
      "post /sync/work/checked",
      "post /sync/work/invite",
      "post /sync/work/join",
      "post /sync/work/link",
      "post /sync/work/requests",
      "post /sync/work/take",
      "post /sync/work/unblock",
      "post /sync/work/words",
    ]
  );
});
