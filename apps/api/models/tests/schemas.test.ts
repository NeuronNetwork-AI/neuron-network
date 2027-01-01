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
import { modelsRoutes, openModelList } from "../index.ts";
import { ListAnswers, PieceAnswers, UploadProgress } from "../schemas.ts";

const HOSTED = Keypair.generate().publicKey.toBase58();
const ALONE = Keypair.generate().publicKey.toBase58();
const UNNAMED = Keypair.generate().publicKey.toBase58();
const OFFERED = [
  { id: "tiny", name: "Tiny", line: "The smallest.", at: HOSTED },
  { id: "big", name: "Big", line: "The largest.", at: ALONE },
];
const NODE_SOURCE = new URL("../../../chain/node/src/upload.rs", import.meta.url);
const STATUS_OF: Record<string, number> = { BAD_REQUEST: 400, FORBIDDEN: 403, NOT_FOUND: 404, REQUEST_TIMEOUT: 408, CONFLICT: 409, PAYLOAD_TOO_LARGE: 413, SERVICE_UNAVAILABLE: 503, INSUFFICIENT_STORAGE: 507 };

async function listening(t: TestContext, answer: http.RequestListener): Promise<string> {
  const server = http.createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function answered(t: TestContext, { lane, canCount }: { lane: boolean; canCount: boolean }): Promise<unknown> {
  const filesDir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-model-files-"));
  t.after(() => fs.rmSync(filesDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(filesDir, `${HOSTED}.nllm`), "12345");
  const machines = canCount ? { result: { withinSecs: 300, value: { [HOSTED]: 2 } } } : { error: { message: "unknown method" } };
  const node = await listening(t, async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    res.end(JSON.stringify(text.includes("getLaneHosts") ? machines : { result: { value: { live: [{ model: HOSTED, length: null }, { model: ALONE, length: null }, { model: UNNAMED, length: 99 }] } } }));
  });
  const nodeUrl = () => node;
  const list = openModelList({ offered: OFFERED, addressOf: (entry) => entry.at, nodeUrl, lane, filesDir });
  const api = createApi({ features: [modelsRoutes({ allowed: () => true, nodeUrl, lane, list })], log: () => {} });
  await api.ready();
  const url = await listening(t, (req, res) => api.answer(req, res));
  return (await fetch(`${url}/feed/models`)).json();
}

for (const chain of [{ lane: true, canCount: true }, { lane: true, canCount: false }, { lane: false, canCount: false }]) {
  test(`the written contract holds the list of a chain ${chain.lane ? "with" : "without"} the lane whose machines are ${chain.canCount ? "counted" : "not counted"}`, async (t) => {
    const { window, models } = ListAnswers[200].parse(await answered(t, chain));
    const shown = models.map(({ id, chat, hosts, bytes }) => [id, chat, hosts, bytes]);
    const unnamed = chain.lane ? [[UNNAMED, false, chain.canCount ? 0 : null, 99]] : [];
    assert.deepEqual([window, shown], chain.canCount ? [300, [["tiny", true, 2, 5], ["big", true, 0, null], ...unnamed]] : [null, [["tiny", true, null, 5], ["big", true, null, null], ...unnamed]]);
  });
}

test("every refusal the node has for an upload is in the written contract, under its status", () => {
  const source = fs.readFileSync(NODE_SOURCE, "utf8").split("// ----- the sending end -----")[0] ?? "";
  const refusals = [...source.matchAll(/StatusCode::([A-Z_]+),\s*"([a-z]+)"/g)].map(([, status = "", code = ""]) => [STATUS_OF[status], code] as const);
  const inContract = new Set(Object.entries(PieceAnswers).flatMap(([status, answer]) => ("error" in answer.shape ? answer.shape.error.options.map((code) => `${status} ${code}`) : [])));
  assert.ok(refusals.length >= 12, String(refusals.length));
  assert.deepEqual(refusals.map(([status, code]) => `${status} ${code}`).filter((refusal) => !inContract.has(refusal)), []);
});

test("the node's account of a file has the fields the written contract has, and only its reason can be null", () => {
  const source = fs.readFileSync(NODE_SOURCE, "utf8");
  const struct = /pub struct Progress \{([^}]*)\}/.exec(source)?.[1] ?? "";
  const sample: Record<string, unknown> = { String: "text", u64: 7, "Option<String>": null };
  const fields = [...struct.matchAll(/pub (\w+): ([\w<>]+)/g)].map(([, name = "", type = ""]) => [name.replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase()), sample[type]]);
  assert.equal(fields.length, Object.keys(UploadProgress.shape).length);
  assert.deepEqual(Object.keys(UploadProgress.parse(Object.fromEntries(fields))).sort(), fields.map(([name]) => name).sort());
  assert.doesNotMatch(struct, /serde/);
});

test("the node's refusal of a piece in the wrong place says where the next one goes", () => {
  assert.equal(PieceAnswers[409].parse({ error: "at", message: "The next piece goes at 7, not 0.", have: 7 }).have, 7);
});

test("every refusal the node gives a piece is one the answers name", () => {
  const source = fs.readFileSync(NODE_SOURCE, "utf8");
  const refusals = [...source.matchAll(/refuse\(\s*StatusCode::(\w+),\s*"(\w+)"/g)].map(([, status = "", error = ""]) => [status, error]);
  const codes: Record<string, keyof typeof PieceAnswers> = { BAD_REQUEST: 400, FORBIDDEN: 403, NOT_FOUND: 404, REQUEST_TIMEOUT: 408, CONFLICT: 409, PAYLOAD_TOO_LARGE: 413, SERVICE_UNAVAILABLE: 503, INSUFFICIENT_STORAGE: 507 };

  assert.ok(refusals.length >= 10, `${refusals.length}`);
  for (const [status = "", error] of refusals) {
    const answer = PieceAnswers[codes[status] ?? 500];
    assert.ok(answer.safeParse({ error, message: "m" }).success, `${status} ${error}`);
  }
});

test("a piece is written down as bytes, with where it goes and what signs it or who sends it", async () => {
  const document = (await documentOf([modelsRoutes({ allowed: () => true, nodeUrl: () => "", lane: true, list: null })])) as { paths: Record<string, { post?: { requestBody: { content: object }; parameters: { name: string }[] } }> };
  const { post } = document.paths["/sync/upload/{model}"] ?? {};
  assert.deepEqual(Object.keys(post?.requestBody.content ?? {}), ["application/octet-stream"]);
  assert.deepEqual(post?.parameters.map(({ name }) => name).sort(), ["at", "model", "x-neuron-sender", "x-neuron-sha256", "x-neuron-signature"]);
});
