import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Keypair } from "@solana/web3.js";
import { freePort, place, runServer } from "./server-run.ts";
import type { Run } from "./server-run.ts";

const LIMIT = { timeout: 90_000 };
const MODEL = "smollm2-360m-instruct";
const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const NOWHERE = "http://127.0.0.1:9";
const CHARACTER = { name: "Pip", trait: "shy", type: "cat", love: "the moon" };
const SLOW_TURNS = ["--pause-ms", "600000"];

type Serving = Run & { get: (at: string, options?: RequestInit) => Promise<Response>; post: (at: string, body: object, viewer?: string) => Promise<Response> };
async function serving(t: TestContext, dir: string, { args = SLOW_TURNS, settings = {} }: { args?: string[]; settings?: Record<string, string> } = {}): Promise<Serving> {
  const run = runServer(t, dir, { args: ["--model", MODEL, "--seed", "6", "--port", String(await freePort()), ...args], settings: { TERMINAL_STATE: path.join(dir, "state.json"), ...settings } });
  const at = await run.url();
  await run.until(async () => fetch(`${at}/health`).then((r) => r.ok, () => false));
  return { ...run, get: (to, options) => fetch(at + to, options), post: (to, body, viewer = "reader") => fetch(at + to, { method: "POST", headers: { "x-real-ip": viewer }, body: JSON.stringify(body) }) };
}

function written(dir: string, name: string, value: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, value);
  return file;
}

test("readers' profiles are served from the log their setting names, and shared to the site that was set", LIMIT, async (t) => {
  const dir = place(t);
  const { get } = await serving(t, dir, { settings: { TERMINAL_PROFILES: written(dir, "elsewhere.jsonl", '{"a":1}\n'), SITE_URL: "https://site.test/" } });

  assert.equal(await (await get("/feed/profiles")).text(), '{"a":1}\n');
  assert.equal((await get(`/feed/share/${WALLET}`, { redirect: "manual" })).headers.get("location"), "https://site.test/story/");
});

test("the story's logs are served from beside its saved state, and the pages' log is hidden while pages are off", LIMIT, async (t) => {
  const dir = place(t);
  for (const name of ["asks", "pages"]) written(dir, `${name}.jsonl`, `{"log":"${name}"}\n`);
  const { get, until } = await serving(t, dir);
  await until(async () => (await get("/feed/story")).ok);

  const story = await (await get("/feed/story")).text();

  assert.equal(story, fs.readFileSync(path.join(dir, "story.jsonl"), "utf8"));
  assert.equal(await (await get("/feed/ask")).text(), '{"log":"asks"}\n');
  assert.equal((await get("/feed/pages")).status, 404);
});

test("on a new chain, a reader signs a profile for that chain", LIMIT, async (t) => {
  const { get, post, until } = await serving(t, place(t), { args: ["--characters", "--season-turns", "2", "--pause-ms", "150"] });
  const chainNow = async (): Promise<string> => (await (await get("/rpc/info")).json() as { genesis: { blockhash: string } }).genesis.blockhash;
  const chain = await chainNow();
  await until(async () => (await chainNow()) !== chain);

  await until(async () => {
    const before = await chainNow();
    const { sign } = await (await post("/feed/profile", { wallet: WALLET, character: CHARACTER })).json() as { sign?: string };
    return String(sign).includes(`Chain: ${before}\n`) && before === (await chainNow());
  });
});

test("one allowance is shared by every feature", LIMIT, async (t) => {
  const dir = place(t);
  written(dir, "story.jsonl", "");
  const { post, until } = await serving(t, dir, { args: ["--picks", ...SLOW_TURNS] });
  const windowNow = (): number => Math.floor(Date.now() / 10_000);

  let tries = 0;
  await until(async () => {
    const [window, viewer] = [windowNow(), `viewer ${++tries}`];
    const picks = await Promise.all(Array.from({ length: 60 }, async () => (await post("/feed/picks", { wallet: WALLET }, viewer)).status));
    const answers = [picks.includes(429), (await post("/feed/picks", { wallet: WALLET }, viewer)).status, (await post("/rpc", { jsonrpc: "2.0", id: 1, method: "getSlot" }, viewer)).status];
    if (window !== windowNow()) return false;
    assert.deepEqual(answers, [false, 429, 429]);
    return true;
  });
});

test("a model kept for holders turns a message without a pass away, and says why", LIMIT, async (t) => {
  const dir = place(t);
  const list = written(dir, "models.json", JSON.stringify([{ id: "kept", model: MODEL, name: "Kept", line: "For holders", holders: true }]));
  const { post, get } = await serving(t, dir, { args: ["--reader-terminal", ...SLOW_TURNS], settings: { TERMINAL_CHAT_MODELS: list, HOLDERS_RPC_URL: NOWHERE } });

  const answer = await post("/feed/chat", { chat: null, text: "hello", model: "kept" });

  assert.deepEqual([answer.status, (await answer.json() as { error: string }).error], [401, "pass"]);
  const signIn = await post("/feed/holder", { wallet: Keypair.generate().publicKey.toBase58() });
  assert.match((await signIn.json() as { sign: string }).sign, /\S/);
  const health = await (await get("/health")).json() as { holders: object; readerTerminal: object };
  assert.ok(health.holders && health.readerTerminal);
});

test("picks and operators' reports say what they need when it isn't there, and the server starts without them", LIMIT, async (t) => {
  const run = await serving(t, place(t), { args: ["--picks", "--operators", ...SLOW_TURNS], settings: { TERMINAL_STATE: "" } });

  assert.match(run.said(), /picks aren't open: the story has no record here \(TERMINAL_STATE\)\noperators' reports aren't taken: that needs --keep-chain, a chain that carries on\n/);
});

test("a log that can't be opened closes its own feature and no other", LIMIT, async (t) => {
  const dir = place(t);
  fs.mkdirSync(path.join(dir, "taken"));
  const settings = { TERMINAL_PICKS: path.join(dir, "taken"), TERMINAL_OPERATORS: path.join(dir, "taken") };
  const run = await serving(t, dir, { args: ["--picks", "--operators", "--keep-chain", ...SLOW_TURNS], settings });

  assert.match(run.said(), /picks aren't open: \S+taken: \w+/);
  assert.match(run.said(), /operators' reports aren't taken: \S+taken: \w+/);
  assert.equal((await run.get("/health")).status, 200);
});
