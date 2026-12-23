import { createRequire } from "node:module";
import path from "node:path";
import { expect, test, vi } from "vite-plus/test";
import { isRecord } from "../server/records.ts";
import { FIXTURES, fixture } from "./oldCode.testing.ts";
import { parseReport } from "./parseReport.ts";

const server = path.resolve(import.meta.dirname, "../../../checkup/server.cjs");

function resultOf(method: string, address: unknown, program: unknown): unknown {
  const found = FIXTURES.map((name) => fixture(name)).find(({ wallet }) => wallet === address);
  const read = Object(found);
  if (method === "getTransactionsForAddress") return { data: read.history ?? [] };
  if (method === "getAccountInfo") return { value: read.account ?? null };
  const accounts: unknown[] = read.tokenAccounts ?? [];
  return { value: accounts.filter((each) => Object(each).account.owner === program) };
}

async function scanned(wallet: string): Promise<unknown> {
  vi.stubEnv("CHECKUP_RPC", "http://rpc.test");
  vi.stubGlobal("fetch", async (_: string, { body }: { readonly body: string }) => {
    const { method, params } = JSON.parse(body);
    const result = resultOf(method, params[0], params[1]?.programId);
    return new Response(JSON.stringify({ result }));
  });
  const loaded: unknown = createRequire(import.meta.url)(server);
  if (!isRecord(loaded)) throw new Error("the server changed");
  const scan = Object(loaded).scan;
  return JSON.parse(JSON.stringify(await scan(wallet)));
}

test.for([
  ["poisoned", { fakes: 4, delegates: 0, handovers: 0 }],
  ["approvals", { fakes: 0, delegates: 10, handovers: 0 }],
  ["handed-over", { fakes: 0, delegates: 0, handovers: 12 }],
] as const)("the server's real answer for the %s wallet is understood", async ([name, counts]) => {
  const answer = await scanned(fixture(name).wallet);

  const report = parseReport(answer);

  if (report?.kind !== "wallet") throw new Error("not read as a wallet");
  const { fakes, delegates, handovers } = report;
  expect({
    fakes: fakes.length,
    delegates: delegates.length,
    handovers: handovers.length,
  }).toMatchObject(counts);
});
