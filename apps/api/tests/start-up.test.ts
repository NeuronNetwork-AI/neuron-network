import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { freePort, place, runServer } from "./server-run.ts";
import type { Run, Step } from "./server-run.ts";

const LIMIT = { timeout: 90_000 };
const MODEL = "smollm2-360m-instruct";
const VOICES = ["lily", "ben", "max", "narrator"];
const WITH_EVERY_KEY = ["--keep-chain", "--post-quantum-keys", "--lane", "--reader-terminal"];
const SLOW_TURNS = ["--pause-ms", "600000"];

type Given = { args?: string[]; settings?: Record<string, string>; turns?: number };

const stateIn = (dir: string): string => path.join(dir, "kept", "state.json");
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
const keysIn = (dir: string): string => path.join(dir, "chain", "keys");
const filesIn = (dir: string): Record<string, string> => Object.fromEntries(fs.readdirSync(dir).sort().map((name) => [name, fs.readFileSync(path.join(dir, name), "utf8")]));
const givenTo = (steps: Step[], wanted: string): unknown[][] => steps.filter(([step]) => step === wanted).map(([, ...given]) => given);
const linesOf = (run: Run, start: RegExp): string[] => run.said().split("\n").filter((line) => start.test(line));

function recording(t: TestContext, dir: string, { args = [], settings = {}, turns = 1 }: Given = {}): Run & { file: string } {
  const file = path.join(dir, "recorded.json");
  const run = runServer(t, dir, { args: ["--model", MODEL, "--seed", "6", "--turns", String(turns), "--record", file, ...args], settings: { TERMINAL_STATE: stateIn(dir), ...settings } });
  return { ...run, file };
}

async function serving(t: TestContext, dir: string, { args = [], settings = {} }: Given = {}): Promise<Run & { at: string }> {
  const run = runServer(t, dir, { args: ["--model", MODEL, "--seed", "6", "--port", String(await freePort()), ...args], settings: { TERMINAL_STATE: stateIn(dir), ...settings } });
  const at = await run.url();
  await run.until(async () => fetch(`${at}/health`).then((r) => r.ok, () => false));
  return { ...run, at };
}

async function told(url: string): Promise<Record<string, any>> {
  return (await fetch(url)).json() as Promise<Record<string, any>>;
}

async function follow(at: string): Promise<{ text: () => string; ended: Promise<unknown> }> {
  const [res]: http.IncomingMessage[] = await once(http.get(`${at}/feed`), "response") as [http.IncomingMessage];
  let text = "";
  res?.on("data", (chunk) => (text += chunk));
  return { text: () => text, ended: once(res as http.IncomingMessage, "end") };
}

test("a start reads the model, then its tokenizer, starts the node, and writes the first turn", LIMIT, async (t) => {
  const run = recording(t, place(t));

  assert.equal(await run.exited, 0, run.said());
  assert.deepEqual(run.names(), ["read the model", "open the tokenizer", "start the node", "write under a key", "open a session", "ask", "close the tokenizer", "stop the node"]);
});

test("a recording holds the greeting and every event of its turns", LIMIT, async (t) => {
  const run = recording(t, place(t));
  await run.exited;

  const { events } = readJson(run.file);

  assert.deepEqual(events.map(({ type }: { type: string }) => type).filter((type: string) => type !== "text"), ["hello", "turn", "work", "end"]);
  assert.match(run.said(), new RegExp(`feed recording to ${run.file}\n`));
});

test("the node is started with a chain made for each run, and nothing that wasn't asked for", LIMIT, async (t) => {
  const dir = place(t);
  const run = recording(t, dir);
  await run.exited;

  const [[options]] = givenTo(run.steps(), "start the node") as [[Record<string, unknown>]];

  const { programSo, ...rest } = options;
  assert.match(String(programSo), /apps\/chain\/target\/deploy\/neuron_llm_rollup\.so$/);
  assert.deepEqual(rest, {
    work: path.join(dir, "chain"), keep: false, storage: null, settlement: null, postQuantumKeys: false, lane: null, txHistorySlots: 5000, blockTimeMs: 50,
    corsOrigins: ["http://localhost:4173", "http://127.0.0.1:4173"], models: [{ path: `/weights/${MODEL}.nllm` }],
  });
});

test("a kept chain is started with its snapshots, its checkpoints to Solana and the lane as they were set", LIMIT, async (t) => {
  const dir = place(t);
  const [operator, inviter] = ["7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot", "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"];
  const run = recording(t, dir, {
    args: ["--keep-chain", "--lane"],
    settings: { SNAPSHOT_EVERY_SLOTS: "50", SETTLEMENT_RPC_URL: "http://solana.test/?api-key=private", SETTLEMENT_CHAIN_ID: "9", SETTLEMENT_SEQUENCER_KEY: " [1,2] ", LANE_GPU: "1", LANE_FROM_SLOT: "11", LANE_AUTHORITY: inviter, LANE_MAX_POSITIONS: "2048", LANE_OPERATORS: operator, LANE_INVITE_KEY: inviter, LANE_WRITE_HERE: "0", LANE_BIGGER_MODELS: "1", LANE_BIGGER_MODELS_FROM: "5000000" },
  });
  assert.equal(await run.exited, 0, run.said());

  const [[options]] = givenTo(run.steps(), "start the node") as [[Record<string, unknown>]];

  assert.deepEqual(options["storage"], { snapshot_every_slots: 50, snapshots_keep: 3, archive_max_bytes: 20e9 });
  assert.deepEqual(options["settlement"], { solana_rpc_url: "${SETTLEMENT_RPC_URL}", chain_id: 9, sequencer_keypair: path.join(dir, "neuron-sequencer.json"), every_blocks: 150 });
  assert.equal(options["sequencerKey"], "[1,2]");
  assert.equal(fs.statSync(path.join(dir, "neuron-sequencer.json")).mode & 0o777, 0o600);
  assert.deepEqual(options["lane"], { gpu: true, authority: inviter, from: 11, maxPositions: 2048, oldest: null, models: null, biggerModels: { from: 5000000 }, operators: { keys: [operator], writeHere: false, inviteKey: inviter, gateKey: null, site: null, keepPayer: true } });
  assert.doesNotMatch(run.said(), /private/);
});

test("a kept chain is picked up again with the same keys, and the story goes on in its session", LIMIT, async (t) => {
  const dir = place(t);
  const first = recording(t, dir, { args: WITH_EVERY_KEY });
  assert.equal(await first.exited, 0, first.said());
  const [keys, saved] = [filesIn(keysIn(dir)), readJson(stateIn(dir))];

  const second = recording(t, dir, { args: WITH_EVERY_KEY, turns: 2 });
  assert.equal(await second.exited, 0, second.said());

  assert.deepEqual(filesIn(keysIn(dir)), keys);
  assert.deepEqual(Object.keys(keys), ["chats.json", "chats.pq.json", "steps.json", "story.pq.json", ...VOICES.flatMap((id) => [`voice-${id}.json`, `voice-${id}.pq.json`])].sort());
  const whose = (run: Run): unknown[] => givenTo(run.steps(), "require a post-quantum key").map(([key]) => key);
  assert.deepEqual(whose(second), whose(first));
  assert.deepEqual(givenTo(second.steps(), "go on with a session"), [[saved.session]]);
});

test("post-quantum keys are set up in one order: the story's key, the key that pays for Steps, the voices, the readers' key", LIMIT, async (t) => {
  const run = recording(t, place(t), { args: WITH_EVERY_KEY });
  assert.equal(await run.exited, 0, run.said());

  const names = run.names();

  assert.deepEqual(names.slice(names.indexOf("start the node"), names.lastIndexOf("read the model")), [
    "start the node", "write under a key", "look for the post-quantum program", "require a post-quantum key", "fund the key that pays for Steps", ...VOICES.map(() => "require a post-quantum key"),
    "write under a key", "send", "require a post-quantum key",
  ]);
});

test("a story key whose post-quantum key file is gone stops the start, and makes no new one", LIMIT, async (t) => {
  const dir = place(t);
  await recording(t, dir, { args: WITH_EVERY_KEY }).exited;
  const file = path.join(keysIn(dir), "story.pq.json");
  fs.rmSync(file);

  const run = recording(t, dir, { args: WITH_EVERY_KEY });

  assert.equal(await run.exited, 1);
  assert.match(run.said(), /post-quantum keys: the story key \w+ has a post-quantum key registered on this chain, and \S+story\.pq\.json is missing\. The chain requires that key, so without it the story key can sign nothing here\. Put the file back/);
  assert.equal(fs.existsSync(file), false);
});

test("a voice whose post-quantum key file is gone gets a new pair, and its old files are kept aside", LIMIT, async (t) => {
  const dir = place(t);
  await recording(t, dir, { args: WITH_EVERY_KEY }).exited;
  const before = filesIn(keysIn(dir));
  fs.rmSync(path.join(keysIn(dir), "voice-ben.pq.json"));

  const run = recording(t, dir, { args: WITH_EVERY_KEY });
  assert.equal(await run.exited, 0, run.said());

  const after = filesIn(keysIn(dir));
  const aside = Object.keys(after).filter((name) => name.includes(".lost-"));
  assert.deepEqual(aside.map((name) => name.replace(/\.lost-.*/, "")), ["voice-ben.json", "voice-ben.pq.json"]);
  assert.equal(after[aside[0] ?? ""], before["voice-ben.json"]);
  assert.notEqual(after["voice-ben.json"], before["voice-ben.json"]);
  assert.equal(after["voice-lily.json"], before["voice-lily.json"]);
});

test("a key file that can't be read is named, and what it holds is not said", LIMIT, async (t) => {
  const dir = place(t);
  await recording(t, dir, { args: WITH_EVERY_KEY }).exited;
  fs.writeFileSync(path.join(keysIn(dir), "chats.json"), "[12,34,private");

  const run = recording(t, dir, { args: WITH_EVERY_KEY });

  assert.equal(await run.exited, 1);
  assert.match(run.said(), /Error: \S+chats\.json is not a readable keypair file/);
  assert.doesNotMatch(run.said(), /12,34|,private/);
});

const HALF_WAY = [
  ["the model", { reached: ["read the model"], args: [] }],
  ["the node", { reached: ["read the model", "open the tokenizer", "start the node"], args: [] }],
  ["a post-quantum key", { reached: ["read the model", "open the tokenizer", "start the node", "write under a key", "look for the post-quantum program"], args: ["--post-quantum-keys"] }],
] as const;
for (const [step, { reached, args }] of HALF_WAY) {
  test(`a start that fails at ${step} says why, stops with code 1, and saves no story`, LIMIT, async (t) => {
    const dir = place(t);
    const run = recording(t, dir, { args: [...args], settings: { STAND_INS_BREAK: step } });

    assert.equal(await run.exited, 1);

    assert.match(run.said(), new RegExp(`Error: .*${step} was made to fail`));
    assert.deepEqual(run.names(), reached);
    assert.equal(fs.existsSync(stateIn(dir)), false);
  });
}

test("a story whose turns keep failing starts its chain again four times, then stops with code 1", LIMIT, async (t) => {
  const run = recording(t, place(t), { settings: { STAND_INS_BREAK: "a turn" } });

  assert.equal(await run.exited, 1);

  assert.equal(givenTo(run.steps(), "start the node").length, 5);
  assert.equal(givenTo(run.steps(), "stop the node").length, 4);
  assert.deepEqual(linesOf(run, /^turn 1 failed/).length, 5);
});

test("a stop ends every open stream with a word about the pause, saves the story, and waits for the node", LIMIT, async (t) => {
  const dir = place(t);
  const run = await serving(t, dir, { args: ["--keep-chain", ...SLOW_TURNS], settings: { STAND_INS_STOP_MS: "300" } });
  const readers = await Promise.all([follow(run.at), follow(run.at)]);
  await run.until(() => readers.every(({ text }) => text().includes('"type":"end"')));

  run.child.kill("SIGTERM");
  await Promise.all(readers.map(({ ended }) => ended));

  assert.equal(await run.exited, 143);
  for (const { text } of readers) assert.match(text().trim().split("\n").at(-1) ?? "", /^data: \{"type":"pause","reason":"update"/);
  assert.match(run.said(), /stopping: the story is saved\nthe node stopped\n$/);
  assert.equal(run.names().at(-1), "stop the node");
  assert.deepEqual([readJson(stateIn(dir)).n, readJson(stateIn(dir)).model], [2, MODEL]);
});

test("a stop in the middle of a turn leaves that turn to the next start", LIMIT, async (t) => {
  const dir = place(t);
  const run = await serving(t, dir, { args: ["--keep-chain"], settings: { STAND_INS_ANSWER_MS: "600000" } });
  await run.until(() => run.names().includes("ask"));
  const reader = await follow(run.at);
  await run.until(() => reader.text().includes('"type":"turn"'));

  run.child.kill("SIGTERM");
  await reader.ended;

  assert.equal(await run.exited, 143);
  assert.match(reader.text(), /"type":"skip","n":1,[^\n]*\n\n[^\n]*\n?data: \{"type":"pause"/);
  assert.equal(readJson(stateIn(dir)).n, 1);
});

test("the server says what runs: its health, its chain and the address of its feed", LIMIT, async (t) => {
  const run = await serving(t, place(t), { args: ["--keep-chain", ...SLOW_TURNS] });
  await run.until(() => run.said().includes("   1 "));

  const [health, info] = [await told(`${run.at}/feed/health`), await told(`${run.at}/rpc/info`)];

  assert.deepEqual(Object.keys(health), ["status", "run", "turn", "chain", "turnsOnChain", "kept", "clients", "asksWaiting", "guestsWaiting", "readerTerminal", "holders", "lending", "privateMachines", "uptimeSeconds", "reads"]);
  assert.deepEqual([health["status"], health["turn"], health["chain"], health["kept"], health["clients"]], ["ok", 1, 1, true, 0]);
  assert.deepEqual(Object.keys(info), ["chain", "genesis", "settlement", "program", "model", "modelName", "parts", "sha256", "session", "cacheParts", "now", "turnsOnChain", "cast", "keys", "asks", "record", "pages", "picks", "guests", "operators", "turns"]);
  assert.deepEqual([info["modelName"], info["genesis"].stateRoot, info["settlement"], info["turns"].length], [MODEL, "root", null, 1]);
  assert.match(run.said(), new RegExp(`at genesis on http://127.0.0.1:9; feed ${run.at}/feed; 600000 ms between turns; one chain, kept in \\S+chain\n`));
});
