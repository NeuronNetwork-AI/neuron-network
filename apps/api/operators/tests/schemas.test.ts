import { ed25519 } from "@noble/curves/ed25519";
import { Keypair } from "@solana/web3.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { eachEntry } from "../../append-log/index.ts";
import { createApi, documentOf } from "../../contract/index.ts";
import { Lending, openReports, operatorsRoutes } from "../index.ts";
import type { OperatorsParts } from "../index.ts";
import { REFUSALS } from "../reports/refusals.ts";
import { OperatorsList, ReportAnswers, ReportPosted, Status, TakenReport, WalletMachines } from "../schemas.ts";
import { WordsToSign } from "../../signatures/index.ts";
import { lendersWho } from "./fixtures/lenders.ts";
import { passOf } from "./fixtures/signed-in.ts";

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const WRITTEN_BEFORE = path.join(import.meta.dirname, "fixtures/written-by-the-first-version.jsonl");
const BLOCK = { blockhash: Keypair.generate().publicKey.toBase58(), stateRoot: "ab".repeat(32) };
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

async function everythingOpen(t: TestContext): Promise<OperatorsParts> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-operators-schemas-"));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  for (const [name, kept] of Object.entries(KEPT_BY_THE_NODE)) fs.writeFileSync(path.join(dataDir, name), JSON.stringify(kept));
  const node = await listening(t, async (req, res) => {
    const { method } = JSON.parse(Buffer.concat(await req.toArray()).toString()) as { method: string };
    res.end(JSON.stringify({ result: method === "getSlot" ? 5000 : { blockhash: BLOCK.blockhash, neuron: { stateRoot: BLOCK.stateRoot } } }));
  });
  const nodeUrl = () => node;
  const reports = openReports({ log: { bytes: 0, add: () => true, info: () => ({ bytes: 0, head: null }) }, logged: (add) => eachEntry(WRITTEN_BEFORE, add), file: WRITTEN_BEFORE, maxBytes: 1, oddAfter: 3, chain: CHAIN, nodeUrl });
  const lending = new Lending({ site: "https://neuronnetwork.dev", dataDir, chances: 3, holders: lendersWho(() => true), access: { of: () => "gated" }, chain: () => CHAIN, key: Keypair.generate() });
  await lending.passing();
  return { allowed: () => true, nodeUrl, lane: true, lists: { dataDir, first: [], chances: 3 }, startedAt: Date.now(), lastAsked: null, reports, lending };
}

async function asking(t: TestContext, given?: OperatorsParts) {
  const parts = given ?? (await everythingOpen(t));
  const api = createApi({ features: [operatorsRoutes(parts)], log: () => {} });
  await api.ready();
  const url = await listening(t, (req, res) => api.answer(req, res));
  return async (at: string, body?: object): Promise<unknown> => (await fetch(url + at, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
}

function signedReport(said: object = {}) {
  const operator = Keypair.generate();
  const body = { v: 1, genesis: CHAIN, key: operator.publicKey.toBase58(), slot: 4990, ...BLOCK, since: 1797000000, from: 4000, checked: 990, software: "neuron-node 0.1.0", at: Math.floor(Date.now() / 1000), ...said };
  const message = `Neuron Network: an operator's report\n${JSON.stringify(body)}`;
  return { message, signature: Buffer.from(ed25519.sign(Buffer.from(message), operator.secretKey.slice(0, 32))).toString("base64") };
}

test("contract and answers agree on the list, with every kind of checker, writer and machine joining", async (t) => {
  const ask = await asking(t);

  const { list, writers, pending } = OperatorsList.parse(await ask("/feed/operators/list"));

  assert.deepEqual([list.length, writers?.length, pending.length], [5, 2, 2]);
});

test("contract and answers agree on a report that is taken, and on one that is refused", async (t) => {
  const ask = await asking(t);
  const report = signedReport();

  assert.ok(ReportPosted.safeParse(report).success);
  assert.equal(TakenReport.parse(await ask("/feed/operators", report)).agrees, true);
  assert.equal(ReportAnswers[400].parse(await ask("/feed/operators", report)).error, "again");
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
