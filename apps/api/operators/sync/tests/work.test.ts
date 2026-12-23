import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { Keypair } from "@solana/web3.js";
import type { PublicKey } from "@solana/web3.js";
import * as modelClient from "../../../../../packages/model-client/index.cjs";
import type { LocalNode, ModelFile, NodeOptions } from "../../../../../packages/model-client/index.cjs";
import * as laneClient from "../../../../../packages/lane-client/lane.cjs";
import { pass } from "../../../http/index.ts";
import { operatorKeys } from "../../lending/operator-keys.ts";
import { passWork, WORK } from "../work-calls.ts";
import { joinLimit } from "../join-limit.ts";

type NodeAsked = Pick<NodeOptions, "work" | "programSo" | "blockTimeMs" | "models"> & { lane: { operators: { keys: string[]; writeHere: boolean } } };
type Words = { readonly vocab: Uint8Array[]; encode: (text: string) => number[] };
type ModelClient = {
  loadInfo: (maxSeq: number) => ModelFile;
  Tokenizer: new (info: ModelFile) => Words;
  startLocalNode: (options: NodeAsked) => Promise<LocalNode>;
};
type ModelAsked = { address: PublicKey | undefined; info: { max_seq: number }; vocab: Uint8Array[] };
type Question = { prompt: number[]; maxNew: number; sampling: { temp: number }; id: number };
type Conversation = { run: () => Promise<{ tokens: number[] }>; read: () => Promise<{ tokens: number[] }> };
type LaneClient = { LaneSession: { create: (llm: modelClient.Llm, model: ModelAsked, question: Question) => Promise<Conversation> } };

const { Llm, CHAIN, REPO } = modelClient;
const { loadInfo, Tokenizer, startLocalNode } = modelClient as unknown as ModelClient;
const { LaneSession } = laneClient as unknown as LaneClient;

const NODE_BIN = process.env.NEURON_NODE_BIN || path.join(CHAIN, "target/release/neuron-node");
const PROGRAM = path.join(CHAIN, "target/deploy/neuron_llm_rollup.so");
const BLOB = path.join(REPO, "packages/model/weights/stories260K.nllm");
const missing = [NODE_BIN, PROGRAM, BLOB, path.join(REPO, "packages/model/target/release/neuron-llm")].filter((f) => !fs.existsSync(f));

const address = () => Keypair.generate().publicKey.toBase58();
const listen = (server: http.Server) => new Promise<string>((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
const said = async (r: Response) => [r.status, r.status === 200 || r.status === 204 ? null : ((await r.json()) as { error: unknown }).error];

test("LANE_OPERATORS is a list of keys", () => {
  const [a, b] = [address(), address()];
  assert.deepStrictEqual(operatorKeys(undefined), []);
  assert.deepStrictEqual(operatorKeys(" \n"), []);
  assert.deepStrictEqual(operatorKeys(`${a},${b}`), [a, b]);
  assert.deepStrictEqual(operatorKeys(` ${a}\n${b}, ${a} `), [a, b], "each key once");
  assert.throws(() => operatorKeys(`${a} someone`), { message: "LANE_OPERATORS lists operators' keys, and number 2 in the list isn't a key" });
  assert.throws(() => operatorKeys(`${a}${b}`), { message: "LANE_OPERATORS lists operators' keys, and number 1 in the list isn't a key" });
});

test("only the calls under /sync/work are passed on", () => {
  for (const url of ["/sync/work/take", "/sync/work/words", "/sync/work/answers", "/sync/work/checked", "/sync/work/invite", "/sync/work/join", "/sync/work/requests"]) assert.ok(WORK.test(url), url);
  for (const url of ["/sync/work", "/sync/work/", "/sync/work/take/", "/sync/work/take/..", "/sync/work/give", "/x/sync/work/take", "/work/take", "/sync/blocks"]) assert.ok(!WORK.test(url), url);
});

test("a machine's link to its wallet is passed on, and the gate's word never is: only the driver tells the node that", () => {
  assert.ok(WORK.test("/sync/work/link"));
  assert.ok(!WORK.test("/sync/work/gate"));
});

test("an address that asks to join a few times an hour is turned away, and the next hour starts again", () => {
  const limit = joinLimit({ perAddress: 3, windowMs: 1000, most: 100 });
  const results = [0, 1, 2, 3, 4].map((i) => (limit.open("1.1.1.1", i) ? (limit.count("1.1.1.1", i), true) : false));
  assert.deepStrictEqual(results, [true, true, true, false, false]);
  assert.ok(limit.open("2.2.2.2", 5), "another address has its own count");
  assert.ok(limit.open("1.1.1.1", 1001), "after the window it starts again");
});

test("looking at the limit uses none of it: only a request the node took is counted", () => {
  const limit = joinLimit({ perAddress: 2, windowMs: 1000, most: 100 });
  for (let i = 0; i < 10; i++) assert.ok(limit.open("1.1.1.1", i), "junk that is never counted");
  limit.count("1.1.1.1", 10);
  limit.count("1.1.1.1", 11);
  assert.ok(!limit.open("1.1.1.1", 12));
});

test("a full list of addresses drops the oldest one and still takes a new address", () => {
  const limit = joinLimit({ perAddress: 1, windowMs: 1000, most: 3 });
  for (const [i, a] of ["a", "b", "c"].entries()) limit.count(a, i);
  assert.ok(!limit.open("a", 3) && !limit.open("b", 3) && !limit.open("c", 3));
  limit.count("d", 4);
  assert.ok(!limit.open("d", 5), "the new address is counted");
  assert.ok(limit.open("a", 5), "the oldest was dropped");
  assert.ok(!limit.open("b", 5) && !limit.open("c", 5), "the others stay counted");
});

test("passWork tells what the node answered, so only a request it took is counted", async () => {
  const node = http.createServer((req, res) => {
    req.resume();
    res.writeHead(req.headers["x-neuron-key"] === "good" ? 200 : 403, { "Content-Type": "application/json" });
    res.end("{}");
  });
  const nodeUrl = await listen(node);
  const answers: number[] = [];
  const server = http.createServer((req, res) => passWork(req, res, nodeUrl, (status) => answers.push(status)));
  const url = await listen(server);
  try {
    for (const key of ["good", "forged", "good"]) await fetch(`${url}/sync/work/join`, { method: "POST", body: "{}", headers: { "x-neuron-key": key } }).then((r) => r.text());
    await fetch(`${url}/sync/work/join`, { method: "POST", body: Buffer.alloc(2048) }).then((r) => r.text());
    assert.deepStrictEqual(answers, [200, 403, 200], "a call the driver turned away isn't reported");
  } finally {
    server.close();
    node.close();
  }
});

test("what is no call, or longer than the node reads, stops at the driver", async () => {
  const server = http.createServer((req, res) => passWork(req, res, "http://127.0.0.1:1"));
  const url = await listen(server);
  const post = (route: string, body: string | Buffer) => fetch(url + route, { method: "POST", body });
  try {
    assert.deepStrictEqual(await said(await fetch(`${url}/sync/work/take`)), [404, "none"]);
    assert.deepStrictEqual(await said(await post("/sync/work/give", "x")), [404, "none"]);
    assert.deepStrictEqual(await said(await post("/sync/work/take", "")), [413, "size"]);
    assert.deepStrictEqual(await said(await post("/sync/work/take", Buffer.alloc(64 * 1024 + 1))), [413, "size"]);
    assert.deepStrictEqual(await said(await post("/sync/work/answers", Buffer.alloc(4 * 1024 * 1024 + 1))), [413, "size"]);
    assert.deepStrictEqual(await said(await post("/sync/work/take", Buffer.alloc(64 * 1024))), [502, "down"]);
    assert.deepStrictEqual(await said(await post("/sync/work/words?x=1", Buffer.alloc(4 * 1024 * 1024))), [502, "down"]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test("what a machine found reading answers again is passed on, up to the 4 MB the node reads", async () => {
  const server = http.createServer((req, res) => passWork(req, res, "http://127.0.0.1:1"));
  const url = await listen(server);
  const post = (body: Buffer) => fetch(`${url}/sync/work/checked`, { method: "POST", body });
  try {
    assert.deepStrictEqual(await said(await post(Buffer.alloc(4 * 1024 * 1024))), [502, "down"]);
    assert.deepStrictEqual(await said(await post(Buffer.alloc(4 * 1024 * 1024 + 1))), [413, "size"]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

type Served = { server: http.Server; seen: Seen; url: string };
type Seen = { take: number; words: number; answers: number; [call: string]: number };

function serve(node: Pick<LocalNode, "url">): Promise<Served> {
  const seen: Seen = { take: 0, words: 0, answers: 0 };
  const server = http.createServer(async (req, res) => {
    const [url = ""] = (req.url ?? "").split("?");
    const route = WORK.exec(url);
    if (route) {
      const call = route[1] ?? "";
      seen[call] = (seen[call] ?? 0) + 1;
      return passWork(req, res, node.url);
    }
    if (req.method === "GET" && (url === "/sync" || url.startsWith("/sync/"))) return pass(req, res, new URL(req.url ?? "", node.url), {});
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const r = await fetch(node.url, { method: "POST", headers: { "content-type": "application/json" }, body: Buffer.concat(chunks) });
    res.writeHead(r.status, { "content-type": "application/json" });
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  return listen(server).then((url) => ({ server, seen, url }));
}

test("an operator's machine writes the answer through the driver, and nobody else's call is taken", { skip: missing.length ? `missing ${missing.join(", ")}` : false, timeout: 180_000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-work-js-"));
  const machine = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-writer-js-"));
  const key = Keypair.generate();
  const keyFile = path.join(machine, "key.json");
  fs.writeFileSync(keyFile, JSON.stringify([...key.secretKey]));
  const node = await startLocalNode({ work, programSo: PROGRAM, blockTimeMs: 50, models: [{ path: BLOB }], lane: { operators: { keys: [key.publicKey.toBase58()], writeHere: false } } });
  const { server, seen, url } = await serve(node);
  const writer = spawn(NODE_BIN, ["write", "--for", url, "--data-dir", path.join(machine, "data"), "--key", keyFile, "--cards", "processor"], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, RUST_LOG: "info" } });
  let log = "";
  writer.stderr.on("data", (d) => (log += d));
  const left = new Promise<number | NodeJS.Signals | null>((resolve) => writer.on("exit", (code, signal) => resolve(code ?? signal)));
  try {
    const info = loadInfo(256);
    const tok = new Tokenizer(info);
    const llm = new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024, pollMs: 25 });
    const prompt = tok.encode("Once upon a time, there was a little dog");
    const s = await LaneSession.create(llm, { address: node.models[0], info: { max_seq: 256 }, vocab: tok.vocab }, { prompt, maxNew: 24, sampling: { temp: 0 }, id: 1 });
    const r = await Promise.race([
      s.run(),
      left.then((how) => {
        throw new Error(`the machine stopped (${how}) before it wrote the answer:\n${log}`);
      }),
    ]);
    assert.ok(r.tokens.length > 0 && r.tokens.length <= 24, `${r.tokens.length} tokens`);
    assert.deepStrictEqual((await s.read()).tokens, [...prompt, ...r.tokens]);
    assert.ok(seen.take > 0 && seen.answers > 0, JSON.stringify(seen));

    const call = (headers: Record<string, string>, body = "{}") => fetch(`${url}/sync/work/take`, { method: "POST", headers, body });
    const unsigned = Buffer.alloc(64).toString("base64");
    assert.deepStrictEqual(await said(await call({ "x-neuron-key": address(), "x-neuron-signature": unsigned })), [403, "key"]);
    assert.deepStrictEqual(await said(await call({})), [403, "key"]);
    assert.deepStrictEqual(await said(await call({ "x-neuron-key": key.publicKey.toBase58(), "x-neuron-signature": unsigned })), [403, "signature"]);

    writer.kill("SIGINT");
    assert.strictEqual(await left, 0, log);
  } finally {
    writer.kill("SIGKILL");
    server.close();
    server.closeAllConnections();
    node.stop();
    await node.done;
  }
  try {
    const standing = JSON.parse(fs.readFileSync(path.join(work, "data", "lane-operators.json"), "utf8"));
    assert.deepStrictEqual(standing[key.publicKey.toBase58()], { written: 1, late: 0, wrong: 0, behind: 0 });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    fs.rmSync(machine, { recursive: true, force: true });
  }
});
