import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Keypair } from "@solana/web3.js";
import { freePort, place, runServer } from "./server-run.ts";
import type { Run } from "./server-run.ts";
import { failsUntilFixed } from "../../../tests/shared/fails-until-fixed.ts";

const LIMIT = { timeout: 90_000 };
const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const NOWHERE = "http://127.0.0.1:9";
const GATE = Keypair.fromSeed(new Uint8Array(32).fill(7));
const LENDING = { LANE_OPERATORS: WALLET, LANE_GATE_KEY: JSON.stringify([...GATE.secretKey]) };

type Told = Record<string, any>;
type Given = { args?: string[]; settings?: Record<string, string> };

async function serving(t: TestContext, dir: string, { args = [], settings = {} }: Given): Promise<Run & { get: (at: string) => Promise<Told> }> {
  const run = runServer(t, dir, { args: ["--port", String(await freePort()), "--pause-ms", "600000", ...args], settings: { TERMINAL_STATE: path.join(dir, "state.json"), ...settings } });
  const at = await run.url();
  await run.until(async () => fetch(`${at}/health`).then((answer) => answer.ok, () => false));
  return { ...run, get: async (to) => (await fetch(at + to)).json() as Promise<Told> };
}

test("the page of what runs tells of each feature that is open, and of the checkpoints on Solana", LIMIT, async (t) => {
  const solana = { SETTLEMENT_RPC_URL: NOWHERE, SETTLEMENT_SEQUENCER_KEY: "[1]", SETTLEMENT_CHAIN_ID: "9" };
  const dir = place(t);
  fs.writeFileSync(path.join(dir, "story.jsonl"), "");
  const { get } = await serving(t, dir, { args: ["--keep-chain", "--asks", "--picks", "--characters", "--operators"], settings: solana });

  const [info, health] = [await get("/rpc/info"), await get("/health")];

  assert.deepEqual(info["settlement"], { chainId: 9, everyBlocks: 150 });
  assert.deepEqual([info["picks"].record.bytes, info["guests"].record.bytes, info["operators"].operators], [0, 0, 0]);
  assert.deepEqual([health["asksWaiting"], health["guestsWaiting"]], [0, 0]);
});

test("the page of what runs says nothing of features that are closed", LIMIT, async (t) => {
  const { get } = await serving(t, place(t), {});

  const [info, health] = [await get("/rpc/info"), await get("/health")];

  assert.deepEqual([info["asks"], info["picks"], info["guests"], info["operators"]], [null, null, null, null]);
  assert.deepEqual([health["asksWaiting"], health["guestsWaiting"]], [null, null]);
});

test("picks are open from a story's very first start", LIMIT, failsUntilFixed("the story's file isn't there yet when picks open, so they stay closed until the server starts again", async (t: TestContext) => {
  const { get } = await serving(t, place(t), { args: ["--picks"] });

  assert.notEqual((await get("/rpc/info"))["picks"], null);
}));

test("a reader's profile counts the questions and picks they sent before the server started", LIMIT, async (t) => {
  const dir = place(t);
  fs.writeFileSync(path.join(dir, "asks.jsonl"), `${JSON.stringify({ type: "asked", id: "q", wallet: WALLET, to: "lily", text: "Why?" })}\n`);
  fs.writeFileSync(path.join(dir, "picks.jsonl"), `${JSON.stringify({ type: "picks", wallet: WALLET, lines: [{ n: 1, pick: "good" }, { n: 2, pick: "not good" }] })}\n`);
  const { get } = await serving(t, dir, { args: ["--characters"] });

  const profile = await get(`/feed/profile?wallet=${WALLET}`);

  assert.deepEqual([profile["questions"].asked, profile["picks"]], [1, { sheets: 1, marked: 2 }]);
});

test("a server that starts again goes on with the same feed, so a page that comes back misses nothing", LIMIT, async (t) => {
  const dir = place(t);
  const first = await serving(t, dir, { args: ["--keep-chain"] });
  const { run } = await first.get("/health");
  await first.until(() => first.said().includes("   1 "));
  first.child.kill("SIGTERM");
  await first.exited;

  const second = await serving(t, dir, { args: ["--keep-chain"] });

  assert.equal((await second.get("/health"))["run"], run);
});

async function nodeThatListens(t: TestContext): Promise<{ url: string; asked: string[] }> {
  const asked: string[] = [];
  const node = http.createServer((req, res) => {
    asked.push(`${req.method} ${req.url} ${req.headers["x-neuron-key"]}`);
    res.end("{}");
  });
  await once(node.listen(0, "127.0.0.1"), "listening");
  t.after(() => node.close());
  return { url: `http://127.0.0.1:${(node.address() as AddressInfo).port}`, asked };
}

test("the node is told which linked wallets pass the gate as soon as the server is up", LIMIT, async (t) => {
  const node = await nodeThatListens(t);
  const { until } = await serving(t, place(t), { args: ["--lane", "--reader-terminal"], settings: { ...LENDING, HOLDERS_RPC_URL: NOWHERE, STAND_INS_NODE_URL: node.url } });

  await until(() => node.asked.includes(`POST /sync/work/gate ${GATE.publicKey.toBase58()}`));
});
