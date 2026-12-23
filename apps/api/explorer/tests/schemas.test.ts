import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";
import { createApi } from "../../contract/index.ts";
import { explorerRoutes, openExplorer } from "../index.ts";
import { REFUSALS } from "../refusals.ts";
import { ChainInfo, RpcAnswers, RpcPosted } from "../schemas.ts";

const LOG = { bytes: 10, head: "hash" };
const SMALL_STORY: ChainInfo = {
  chain: 1,
  program: "program",
  model: "model",
  modelName: "stories15M",
  parts: ["part"],
  sha256: "ab",
  turnsOnChain: 1,
  cast: [{ id: "mia", name: "Mia", handle: "@mia", session: "mia's", lines: 1, linesOnChain: 1 }],
  turns: [{ n: 1, who: "mia", name: "Mia", line: "Hello.", tokens: 3, stepTxs: 4, slots: [5, 6], session: "mia's", promptTx: "tx" }],
};
const LIVE_STORY: ChainInfo = {
  ...SMALL_STORY,
  genesis: { blockhash: "hash", stateRoot: "root", time: 1 },
  settlement: { chainId: 1, everyBlocks: 150 },
  session: "story",
  lane: true,
  cacheParts: [],
  now: { n: 2, who: "mia", kind: "speech" },
  cast: [{ id: "mia", name: "Mia", handle: "@mia", session: "story", signer: null, lines: 1, linesOnChain: 1 }],
  keys: { program: "keys", scheme: "ML-DSA-44", from: 0, story: "key", steps: "payer" },
  asks: { max: 200, waiting: 0 },
  record: LOG,
  pages: { program: "record", record: "account", id: 1, posted: 1, last: { page: 1, entries: [1, 2], turns: [1, 2], lines: 2, bytes: 90, at: "2026-12-01T00:00:00.000Z" }, problem: null },
  picks: { size: 10, sheets: 1, picks: 9, wallets: 1, record: LOG },
  guests: { profiles: 1, waiting: 0, staying: 0, sent: 1, pictures: true, record: LOG },
  operators: { operators: 1, active: 1, reports: 3, record: LOG },
  turns: [{ n: 1, who: "mia", name: "Mia", line: "Hello.", tokens: 3, stepTxs: 1, slots: [5, 6], answerSlot: 6, session: "story", promptTx: "tx", ask: { id: "ask", by: "wallet", text: "Why?" } }],
};

async function listening(t: TestContext, server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function answerOf(req: http.IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of req) text += chunk;
  const calls: { id: number; method: string }[] = JSON.parse(text);
  return JSON.stringify(calls.map(({ id, method }) => (method === "getBlock" ? { jsonrpc: "2.0", id, error: { code: -32004, message: "Block not available" } } : { jsonrpc: "2.0", id, result: 7 })));
}

async function callerOf(t: TestContext, { allowed = () => true, nodeUp = true, info = () => LIVE_STORY }: { allowed?: () => boolean; nodeUp?: boolean; info?: () => ChainInfo } = {}) {
  const node = await listening(t, http.createServer(async (req, res) => (nodeUp ? res.end(await answerOf(req)) : res.destroy())));
  const explorer = openExplorer({ url: () => node, node: () => "node", info }, { now: Date.now, later: () => {} });
  const api = createApi({ features: [explorerRoutes({ allowed, explorer, info, notices: null, log: () => {} })], log: () => {} });
  await api.ready();
  const base = await listening(t, http.createServer((req, res) => api.answer(req, res)));
  const post = async (body: string) => {
    const answer = await fetch(`${base}/rpc`, { method: "POST", body, headers: { connection: "close" } });
    return { status: answer.status, body: (await answer.json()) as unknown };
  };
  const whatRuns = async (): Promise<unknown> => (await fetch(`${base}/rpc/info`, { headers: { connection: "close" } })).json();
  return { post, whatRuns };
}

test("contract and answers agree for one call, for a batch, and for what the node or the window refuses", async (t) => {
  const { post } = await callerOf(t);
  const lookup = { jsonrpc: "2.0", id: 1, method: "getSlot", params: [] };
  const batch = [lookup, { ...lookup, method: "getBlock" }, { ...lookup, method: "requestAirdrop" }];

  for (const asked of [lookup, batch]) {
    assert.ok(RpcPosted.safeParse(asked).success);
    const { status, body } = await post(JSON.stringify(asked));
    assert.equal(status, 200);
    assert.ok(RpcAnswers[200].safeParse(body).success, JSON.stringify(body));
  }
});

test("contract and answers agree in every refusal of a whole request", async (t) => {
  const lookup = '{"jsonrpc":"2.0","id":1,"method":"getSlot"}';
  const broken = () => {
    throw new Error("boom");
  };
  const refused = [
    [400, {}, "nope"],
    [400, {}, "[]"],
    [413, {}, " ".repeat(65_537)],
    [429, { allowed: () => false }, lookup],
    [500, { allowed: broken }, lookup],
    [502, { nodeUp: false }, lookup],
  ] as const;

  for (const [status, given, asked] of refused) {
    const { post } = await callerOf(t, given);
    const answer = await post(asked);
    assert.equal(answer.status, status);
    assert.ok(RpcAnswers[status].safeParse(answer.body).success, JSON.stringify(answer.body));
  }
});

test("catalogue and contract hold the same refusals, each under its own status", () => {
  const inContract = ([400, 413, 429, 502] as const).flatMap((status) => [...RpcAnswers[status].shape.error.shape.code.values].map((code) => `${status} ${code}`));
  const inCatalogue = Object.values(REFUSALS).map(({ status, code }) => `${status} ${code}`);

  assert.deepEqual(new Set(inContract), new Set(inCatalogue));
});

for (const [what, running] of [["the live story", LIVE_STORY], ["a small story model", SMALL_STORY]] as const) {
  test(`contract and answers agree in what runs here, with ${what}`, async (t) => {
    const { whatRuns } = await callerOf(t, { info: () => running });

    assert.deepEqual(ChainInfo.parse(await whatRuns()), running);
  });
}
