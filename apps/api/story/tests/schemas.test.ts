import { ed25519 } from "@noble/curves/ed25519";
import { PublicKey } from "@solana/web3.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";
import { createApi, documentOf } from "../../contract/index.ts";
import { openAsks } from "../asks/log.ts";
import { STATUS_OF } from "../asks/refusals.ts";
import { StoryEvent } from "../events.ts";
import { openFeed, storyRoutes } from "../index.ts";
import { AskAnswers, AskPosted, MessageToSign, TakenAsk } from "../schemas.ts";

const LIMIT = { timeout: 20_000 };
const CHAIN = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const SECRET = new Uint8Array(32).fill(7);
const WALLET = new PublicKey(ed25519.getPublicKey(SECRET)).toBase58();
const NO_FILES = { asks: null, story: null, pages: null };

type Document = { paths: Record<string, Record<string, { responses: Record<string, { content: object }> }>> };

function routes() {
  const feed = openFeed();
  const asks = openAsks({ file: null, cast: [{ id: "lily", name: "Lily" }], chain: CHAIN, saved: null, onNoted: () => {}, emit: feed.emit });
  return storyRoutes({ allowed: () => true, files: NO_FILES, asks, feed, hello: () => ({ type: "hello" }) });
}

async function pagePosting(t: TestContext) {
  const api = createApi({ features: [routes()], log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed/ask`;
  return async (body: object): Promise<unknown> => (await fetch(at, { method: "POST", body: JSON.stringify(body) })).json();
}

test("contract and answers agree in both steps of a question, and in a refusal", LIMIT, async (t) => {
  const post = await pagePosting(t);

  const written = { wallet: WALLET, to: "lily", text: "What is it?" };
  const { sign } = MessageToSign.parse(await post(written));
  const signed = { message: sign, signature: Buffer.from(ed25519.sign(Buffer.from(sign), SECRET)).toString("base64") };
  TakenAsk.parse(await post(signed));

  for (const body of [written, signed]) assert.ok(AskPosted.safeParse(body).success, Object.keys(body).join());
  assert.equal(AskAnswers[400].parse(await post(signed)).error, "again");
});

test("the code and the contract give each refusal the same status", () => {
  const inContract = ([400, 429] as const).flatMap((status) => AskAnswers[status].shape.error.options.map((code) => `${status} ${code}`));
  const inCode = Object.entries(STATUS_OF).map(([code, status]) => `${status} ${code}`);

  assert.deepEqual(inContract.filter((refusal) => refusal !== "400 body").sort(), inCode.sort());
});

test("the document names each address of the story, and the live feed only as something to read", async () => {
  const { paths } = (await documentOf([routes()])) as Document;

  const addresses = Object.entries(paths).map(([path, methods]) => `${Object.keys(methods).join()} ${path}`);
  assert.deepEqual(addresses.sort(), ["get /feed", "get /feed/pages", "get /feed/story", "get,post /feed/ask"]);
  assert.deepEqual(Object.keys(paths["/feed"]?.["get"]?.responses["200"]?.content ?? {}), ["text/event-stream"]);
});

test("the events the first version sent are the ones the types describe, field for field", () => {
  const told = JSON.parse(fs.readFileSync(new URL("fixtures/written-by-the-first-version/told.json", import.meta.url), "utf8")) as { events: { type: string; t: number; seq?: number }[] };
  const events = told.events.map(({ t: _at, seq: _number, ...event }) => event);

  for (const event of events) assert.deepEqual(StoryEvent.parse(event), event);

  assert.deepEqual([...new Set(events.map(({ type }) => type))].sort(), ["ask", "chain", "chapter", "end", "pass", "retry", "skip", "text", "turn", "work"]);
});
