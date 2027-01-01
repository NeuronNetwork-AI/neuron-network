import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Keypair } from "@solana/web3.js";
import { NEURON_MINT } from "../../wallet-gate/index.ts";
import { readSettings } from "../index.ts";

const HOME = path.join(import.meta.dirname, "../..");
const REPO = path.join(HOME, "../..");
const CHAIN = path.join(REPO, "apps/chain");
const OPERATOR = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const INVITER = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const GATE_KEY = JSON.stringify([...Keypair.fromSeed(new Uint8Array(32).fill(7)).secretKey]);
const GATE_ADDRESS = Keypair.fromSeed(new Uint8Array(32).fill(7)).publicKey.toBase58();
const KEPT = { TERMINAL_KEEP_CHAIN: "1" };
const SOLANA = { ...KEPT, SETTLEMENT_RPC_URL: "http://solana.test" };

const read = (env: Record<string, string> = {}, argv: string[] = []) => readSettings({ argv, env });

test("with nothing set, a story runs here on a chain of its own, with every feature for readers off", () => {
  const { story, ...settings } = read();
  const { seed, ...told } = story;

  assert.ok(Number.isInteger(seed) && seed >= 0 && seed < 1e9);
  assert.deepEqual(told, { turns: Infinity, seasonTurns: Infinity, pauseMs: 0, record: null, soFar: false, debug: false, pages: null });
  assert.deepEqual(settings, {
    model: "smollm2-360m-instruct",
    web: { host: "127.0.0.1", port: 4174, origins: [] },
    chain: { work: path.join(CHAIN, "target/terminal"), workNamed: "target/terminal", keep: false, storage: null, settlement: null, postQuantumKeys: false, lane: null },
    features: { asks: false, picks: false, characters: false, readerTerminal: false, operators: false, pages: false },
    files: {
      state: null, asks: null, story: null, picks: null, profiles: null, pages: null, readerSessions: null, operators: null,
      chatModels: undefined, gateAccess: path.join(HOME, "deploy/gate-access.json"), fonts: path.join(REPO, "packages/model/weights/fonts"),
    },
    reports: { maxBytes: 1024 ** 3, oddAfter: 3 },
    gate: { env: {}, mint: NEURON_MINT, priceUrl: "https://lite-api.jup.ag/price/v3" },
    lending: null,
    privateQuestions: null,
    site: "https://neuronnetwork.dev",
  });
});

test("an option wins over its variable, and either gives the value", () => {
  const both = [["model", "NEURON_MODEL"], ["port", "PORT"], ["host", "FEED_HOST"], ["pause-ms", "TURN_PAUSE_MS"], ["season-turns", "SEASON_TURNS"]] as const;
  const env = Object.fromEntries(both.map(([, name], i) => [name, String(i + 1)]));
  const argv = both.flatMap(([option], i) => [`--${option}`, String(i + 11)]);
  const told = ({ model, web, story }: ReturnType<typeof read>) => [model, web.port, web.host, story.pauseMs, story.seasonTurns];

  assert.deepEqual(told(read(env)), ["1", 2, "3", 4, 5]);
  assert.deepEqual(told(read(env, argv)), ["11", 12, "13", 14, 15]);
});

test("the turns, the seed and the recording are only options", () => {
  const { story } = read({ TURNS: "9" }, ["--turns", "40", "--seed", "12", "--record", "apps/site/story/recorded.json"]);

  assert.deepEqual([story.turns, story.seed, story.record], [40, 12, "apps/site/story/recorded.json"]);
});

const FLAGS = [
  ["asks", "VISITOR_ASKS", (s: ReturnType<typeof read>) => s.features.asks],
  ["picks", "READER_PICKS", (s: ReturnType<typeof read>) => s.features.picks],
  ["characters", "READER_CHARACTERS", (s: ReturnType<typeof read>) => s.features.characters],
  ["reader-terminal", "READER_TERMINAL", (s: ReturnType<typeof read>) => s.features.readerTerminal],
  ["operators", "OPERATORS", (s: ReturnType<typeof read>) => s.features.operators],
  ["pages", "STORY_PAGES", (s: ReturnType<typeof read>) => s.features.pages && s.story.pages !== null],
  ["so-far", "STORY_SO_FAR", (s: ReturnType<typeof read>) => s.story.soFar],
  ["keep-chain", "TERMINAL_KEEP_CHAIN", (s: ReturnType<typeof read>) => s.chain.keep && s.chain.storage !== null],
  ["post-quantum-keys", "POST_QUANTUM_KEYS", (s: ReturnType<typeof read>) => s.chain.postQuantumKeys],
  ["lane", "MODEL_LANE", (s: ReturnType<typeof read>) => s.chain.lane !== null],
] as const;
for (const [option, name, isOn] of FLAGS) {
  test(`--${option} is on by being there, and ${name} by a 1 and nothing else`, () => {
    for (const [env, argv] of [[{ [name]: "1" }, []], [{}, [`--${option}`]], [{}, [`--${option}`, "0"]], [{ [name]: "0" }, [`--${option}`]]] as const) assert.equal(isOn(read(env, [...argv])), true, JSON.stringify([env, argv]));
    for (const value of ["", "0", "true", "yes", "on", " 1"]) assert.equal(isOn(read({ [name]: value })), false, value);
  });
}

test("every log and file is kept beside the saved story, unless it is given a place of its own", () => {
  const beside = read({ TERMINAL_STATE: "/data/terminal-state.json" }).files;
  const names = { TERMINAL_ASKS: "asks", TERMINAL_STORY: "story", TERMINAL_PICKS: "picks", TERMINAL_PROFILES: "profiles", TERMINAL_PAGES: "pages", TERMINAL_READER_SESSIONS: "readerSessions", TERMINAL_OPERATORS: "operators", TERMINAL_CHAT_MODELS: "chatModels", GATE_ACCESS_FILE: "gateAccess", NEURON_FONTS: "fonts" } as const;
  const placed = read({ TERMINAL_STATE: "/data/terminal-state.json", ...Object.fromEntries(Object.keys(names).map((name) => [name, `/else/${name}`])) }).files;

  const { chatModels: _chatModels, gateAccess: _gateAccess, fonts: _fonts, ...logs } = beside;
  assert.deepEqual(logs, { state: "/data/terminal-state.json", asks: "/data/asks.jsonl", story: "/data/story.jsonl", picks: "/data/picks.jsonl", profiles: "/data/profiles.jsonl", pages: "/data/pages.jsonl", readerSessions: "/data/reader-sessions.json", operators: "/data/operators.jsonl" });
  for (const [name, file] of Object.entries(names)) assert.equal(placed[file], `/else/${name}`);
});

test("without a saved story, operators' reports go beside a chain that carries on", () => {
  assert.equal(read({ ...KEPT, TERMINAL_WORK: "/data/chain" }).files.operators, "/data/chain/operators.jsonl");
  assert.equal(read({ TERMINAL_WORK: "/data/chain" }).files.operators, null);
});

test("a chain's place is found from the chain's folder, and named as it was given", () => {
  const { work, workNamed } = read({ TERMINAL_WORK: "target/mine" }).chain;

  assert.deepEqual([work, workNamed], [path.join(CHAIN, "target/mine"), "target/mine"]);
});

test("a kept chain has its snapshots and its archive's size, in the words of the node's own settings", () => {
  assert.deepEqual(read(KEPT).chain.storage, { snapshot_every_slots: 1000, snapshots_keep: 3, archive_max_bytes: 20e9 });
  assert.deepEqual(read({ ...KEPT, SNAPSHOT_EVERY_SLOTS: "50", ARCHIVE_MAX_BYTES: "0" }).chain.storage, { snapshot_every_slots: 50, snapshots_keep: 3, archive_max_bytes: 0 });
});

test("checkpoints to Solana take the sequencer's key from a file or as it is, and a file wins", () => {
  const given = { ...SOLANA, SETTLEMENT_SEQUENCER_KEY: " [1,2] " };

  assert.deepEqual(read(given).chain.settlement, { chainId: 1, everyBlocks: 150, key: { text: "[1,2]" } });
  assert.deepEqual(read({ ...given, SETTLEMENT_SEQUENCER_KEYPAIR: "/keys/s.json", SETTLEMENT_CHAIN_ID: "9", SETTLEMENT_EVERY_BLOCKS: "20" }).chain.settlement, { chainId: 9, everyBlocks: 20, key: { file: "/keys/s.json" } });
});

test("the lane is given its rules and the machines that may write on it", () => {
  const plain = { gpu: false, authority: null, from: null, maxPositions: null, oldest: null, models: null, biggerModels: null, outside: null };
  const outside = { keys: [OPERATOR], inviteKey: INVITER, writeHere: false, gateKey: GATE_ADDRESS, site: "https://neuronnetwork.dev" };

  assert.deepEqual(read({ MODEL_LANE: "1" }).chain.lane, plain);
  assert.deepEqual(
    read({ MODEL_LANE: "1", LANE_GPU: "1", LANE_AUTHORITY: INVITER, LANE_FROM_SLOT: "11", LANE_MAX_POSITIONS: "2048", LANE_OLDEST_VERSION: "0.2.0 from 2027-01-15", LANE_MODELS: ` ${OPERATOR},${INVITER} `, LANE_BIGGER_MODELS: "1", LANE_BIGGER_MODELS_FROM: "5000000", LANE_OPERATORS: `${OPERATOR}, ${OPERATOR}`, LANE_INVITE_KEY: INVITER, LANE_WRITE_HERE: "0", LANE_GATE_KEY: GATE_KEY }).chain.lane,
    { gpu: true, authority: INVITER, from: 11, maxPositions: 2048, oldest: "0.2.0 from 2027-01-15", models: [OPERATOR, INVITER], biggerModels: { from: 5000000 }, outside },
  );
  assert.deepEqual(read({ MODEL_LANE: "1", LANE_MODELS: "none" }).chain.lane?.models, []);
  assert.deepEqual(read({ MODEL_LANE: "1", LANE_INVITE_KEY: INVITER }).chain.lane?.outside, { keys: [], inviteKey: INVITER, writeHere: true, gateKey: null, site: null });
});

test("bigger models start with the next block unless a block is given, and only when asked for", () => {
  const bigger = (env: Record<string, string>) => read({ MODEL_LANE: "1", ...env }).chain.lane?.biggerModels;

  assert.deepEqual([bigger({ LANE_BIGGER_MODELS: "1" }), bigger({ LANE_BIGGER_MODELS: "1", LANE_BIGGER_MODELS_FROM: "42" }), bigger({ LANE_BIGGER_MODELS: "0" }), bigger({})], [{ from: null }, { from: 42 }, null, null]);
});

test("the gate's word to the node goes out every 30 seconds unless told, and under the gate key", () => {
  const given = { LANE_OPERATORS: OPERATOR, LANE_GATE_KEY: GATE_KEY };
  const lending = (env: Record<string, string>) => {
    const { key, ...rest } = read({ ...given, ...env }).lending ?? {};
    return [key?.publicKey.toBase58(), rest];
  };

  assert.deepEqual(lending({}), [GATE_ADDRESS, { everyMs: 30_000, first: [OPERATOR] }]);
  for (const seconds of ["1", "120", "1.5"]) assert.deepEqual(lending({ LANE_GATE_SECONDS: seconds }), [GATE_ADDRESS, { everyMs: Number(seconds) * 1000, first: [OPERATOR] }]);
});

test("the gate key may be in a file", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-settings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "gate.json");
  fs.writeFileSync(file, GATE_KEY);

  assert.equal(read({ LANE_OPERATORS: OPERATOR, LANE_GATE_KEY_FILE: file }).lending?.key.publicKey.toBase58(), GATE_ADDRESS);
});

test("the wallet gate is given its own variables and no other", () => {
  const own = { GATE_PROVIDERS: "one,two", GATE_ONE_RPC_URL: "http://one.test", HOLDERS_RPC_URL: "http://old.test", HOLDERS_MINT: INVITER, HOLDERS_PRICE_URL: "http://price.test", HELIUS_API_KEY: "private" };

  assert.deepEqual(read({ ...own, PAGES_KEY: "[1]", LANE_GPU: "1", PATH: "/bin" }).gate, { env: own, mint: INVITER, priceUrl: "http://price.test" });
});

test("the pages on Solana take the recorder's key as it is before a file's name", () => {
  const given = { STORY_PAGES: "1", TERMINAL_STATE: "/data/state.json", PAGES_KEYPAIR: "/keys/p.json" };

  assert.deepEqual(read(given).story.pages, { url: undefined, key: "/keys/p.json", id: 1, program: undefined, log: "/data/pages.jsonl", priority: 0 });
  assert.deepEqual(read({ ...given, PAGES_KEY: "[1]", PAGES_RPC_URL: "http://solana.test", PAGES_ID: "1000", PAGES_PROGRAM: INVITER, PAGES_PRIORITY: "5" }).story.pages, { url: "http://solana.test", key: "[1]", id: 1000, program: INVITER, log: "/data/pages.jsonl", priority: 5 });
});

test("pages of other sites that may call are listed with commas, and the site's address loses its last slashes", () => {
  const { web, site } = read({ FEED_ORIGINS: " http://a.test ,,http://b.test,", SITE_URL: "http://site.test//" });

  assert.deepEqual([web.origins, site], [["http://a.test", "http://b.test"], "http://site.test"]);
});

test("an empty variable is one that isn't set", () => {
  const names = ["NEURON_MODEL", "PORT", "FEED_HOST", "TURN_PAUSE_MS", "SEASON_TURNS", "FEED_ORIGINS", "TERMINAL_STATE", "TERMINAL_ASKS", "TERMINAL_WORK", "TERMINAL_OPERATORS_MAX_MB", "TERMINAL_OPERATORS_ODD_AFTER", "SETTLEMENT_RPC_URL", "LANE_OPERATORS", "LANE_INVITE_KEY", "LANE_FROM_SLOT", "LANE_MAX_POSITIONS", "LANE_OLDEST_VERSION", "LANE_MODELS", "LANE_BIGGER_MODELS", "LANE_BIGGER_MODELS_FROM", "LANE_GATE_SECONDS", "LANE_GATE_KEY", "HOLDERS_PRICE_URL", "SITE_URL", "NEURON_FONTS"];
  const { story, gate, ...empty } = read(Object.fromEntries(names.map((name) => [name, ""])));
  const { story: { seed: _seed, ...told }, gate: usual, ...plain } = read();

  assert.deepEqual([empty, { ...story, seed: undefined }, gate.priceUrl], [plain, { ...told, seed: undefined }, usual.priceUrl]);
});

const TAKEN = [
  ["a pause that isn't a number is no pause", { TURN_PAUSE_MS: "slowly" }, [], (s: ReturnType<typeof read>) => s.story.pauseMs, 0],
  ["a season that isn't a number never ends", { SEASON_TURNS: "summer" }, [], (s: ReturnType<typeof read>) => s.story.seasonTurns, Infinity],
  ["a count of turns that isn't a number is none", {}, ["--turns", "many"], (s: ReturnType<typeof read>) => s.story.turns, 0],
  ["a size for the reports' log that isn't a number is no limit", { TERMINAL_OPERATORS_MAX_MB: "big" }, [], (s: ReturnType<typeof read>) => s.reports.maxBytes, Infinity],
  ["--pause-ms with no value is one", {}, ["--pause-ms"], (s: ReturnType<typeof read>) => s.story.pauseMs, 1],
  ["--port with no value is one", {}, ["--port", "--lane"], (s: ReturnType<typeof read>) => s.web.port, 1],
  ["--host with no value is every address", {}, ["--host"], (s: ReturnType<typeof read>) => s.web.host, ""],
  ["a port isn't looked at while recording", { PORT: "none" }, ["--record", "a.json"], (s: ReturnType<typeof read>) => s.story.record, "a.json"],
  ["numbers for a kept chain aren't looked at without one", { SNAPSHOT_EVERY_SLOTS: "often", SETTLEMENT_CHAIN_ID: "one" }, [], (s: ReturnType<typeof read>) => s.chain.storage, null],
  ["a key that adds models isn't looked at without the lane", { LANE_AUTHORITY: "someone" }, [], (s: ReturnType<typeof read>) => s.chain.lane, null],
  ["bigger models aren't asked for without the lane", { LANE_BIGGER_MODELS: "1" }, [], (s: ReturnType<typeof read>) => s.chain.lane, null],
] as const;
for (const [what, env, argv, told, value] of TAKEN) {
  test(`${what}, as it was`, () => {
    assert.equal(told(read({ ...env }, [...argv])), value);
  });
}

const REFUSED = [
  [{ PORT: "http" }, [], /PORT or --port is a whole number from 0 to 65535, not http/],
  [{}, ["--port", "65536"], /PORT or --port is .*not 65536/],
  [{}, ["--port", "80.5"], /PORT or --port is .*not 80\.5/],
  [{}, ["--model"], /--model needs the name of a model/],
  [{}, ["--record", "--turns", "2"], /--record needs the name of a file/],
  [{ NEURON_MODEL: "judge" }, [], /NEURON_MODEL or --model names a chat model.*judge isn't one/],
  [{ ...KEPT, SNAPSHOT_EVERY_SLOTS: "often" }, [], /SNAPSHOT_EVERY_SLOTS is a whole number of 1 or more, not often/],
  [{ ...KEPT, SNAPSHOT_EVERY_SLOTS: "0" }, [], /SNAPSHOT_EVERY_SLOTS is a whole number of 1 or more, not 0/],
  [{ ...KEPT, ARCHIVE_MAX_BYTES: "-1" }, [], /ARCHIVE_MAX_BYTES is a whole number of 0 or more, not -1/],
  [{ SETTLEMENT_RPC_URL: "http://solana.test" }, [], /SETTLEMENT_RPC_URL needs --keep-chain/],
  [SOLANA, [], /SETTLEMENT_RPC_URL is set but not the sequencer's key/],
  [{ ...SOLANA, SETTLEMENT_SEQUENCER_KEYPAIR: "k", SETTLEMENT_CHAIN_ID: "1.5" }, [], /SETTLEMENT_CHAIN_ID is a whole number of 0 or more, not 1\.5/],
  [{ ...SOLANA, SETTLEMENT_SEQUENCER_KEYPAIR: "k", SETTLEMENT_EVERY_BLOCKS: "0" }, [], /SETTLEMENT_EVERY_BLOCKS is a whole number of 1 or more, not 0/],
  [{ TERMINAL_OPERATORS_ODD_AFTER: "0" }, [], /TERMINAL_OPERATORS_ODD_AFTER must be a whole number of blocks, 1 or more, not 0/],
  [{ LANE_OPERATORS: "someone" }, [], /LANE_OPERATORS lists operators' keys, and number 1 in the list isn't a key/],
  [{ LANE_INVITE_KEY: "someone" }, [], /LANE_INVITE_KEY is a key's address, and what it holds isn't one/],
  [{ LANE_AUTHORITY: "someone" }, ["--lane"], /LANE_AUTHORITY is a key's address, and what it holds isn't one/],
  [{ LANE_FROM_SLOT: "0" }, [], /LANE_FROM_SLOT is the block the lane starts at/],
  [{ LANE_GATE_SECONDS: "0.9" }, [], /LANE_GATE_SECONDS is how often .*from 1 to 120, not 0\.9/],
  [{ LANE_GATE_KEY: "[1]", LANE_GATE_KEY_FILE: "k" }, [], /Set LANE_GATE_KEY_FILE or LANE_GATE_KEY, not both/],
  [{ LANE_GATE_KEY: JSON.stringify(new Array(64).fill(1)) }, [], /The gate key \(LANE_GATE_KEY_FILE or LANE_GATE_KEY\) can't be used/],
  [{ LANE_GATE_KEY: GATE_KEY }, [], /The gate key .*neither LANE_OPERATORS nor LANE_INVITE_KEY lets any in/],
  [{ LANE_MAX_POSITIONS: "1048577" }, [], /LANE_MAX_POSITIONS is how many words .*not 1048577/],
  [{ LANE_OLDEST_VERSION: "0.2.0" }, [], /LANE_OLDEST_VERSION is the oldest neuron-node .*not 0\.2\.0/],
  [{ LANE_OLDEST_VERSION: "0.2.0 from 2027-13-01" }, [], /LANE_OLDEST_VERSION is the oldest neuron-node .*not 0\.2\.0 from 2027-13-01/],
  [{ LANE_WRITE_HERE: "0" }, [], /LANE_WRITE_HERE=0 leaves every answer to operators' machines/],
  [{ LANE_MODELS: "nine,ten" }, [], /LANE_MODELS is the addresses of the models .*nine isn't one/],
  [{ LANE_BIGGER_MODELS_FROM: "5000000" }, [], /LANE_BIGGER_MODELS_FROM says when bigger models start: set LANE_BIGGER_MODELS=1 as well/],
  [{ LANE_BIGGER_MODELS: "1", LANE_BIGGER_MODELS_FROM: "0" }, [], /LANE_BIGGER_MODELS_FROM is the block bigger models start at, .*not 0/],
  [{ LANE_BIGGER_MODELS: "1", LANE_BIGGER_MODELS_FROM: "soon" }, [], /LANE_BIGGER_MODELS_FROM is the block bigger models start at, .*not soon/],
] as const;
for (const [env, argv, message] of REFUSED) {
  test(`${JSON.stringify({ ...env, argv }).slice(0, 90)} is refused by name`, () => {
    assert.throws(() => read({ ...env }, [...argv]), message);
  });
}

test("a refusal never says what a secret holds", () => {
  const secret = "private-words";
  const refused = [{ LANE_GATE_KEY: secret }, { LANE_GATE_KEY: `[${secret}]` }, { LANE_INVITE_KEY: secret }, { SETTLEMENT_RPC_URL: `http://solana.test/?api-key=${secret}` }, { ...KEPT, SETTLEMENT_RPC_URL: `http://solana.test/?api-key=${secret}` }];

  for (const env of refused) assert.throws(() => read(env), (e) => e instanceof Error && !`${e.stack}${JSON.stringify(e)}${e.cause ?? ""}`.includes(secret));
});

const TESTING = /\.test\.|\/(tests|fixtures|scripts)\//;
test("nothing else in the server reads the environment", () => {
  const files = fs.readdirSync(HOME, { recursive: true, encoding: "utf8" }).filter((file) => /\.(ts|cjs)$/.test(file) && !TESTING.test(`/${file}`));

  const readers = files.filter((file) => /process\s*\.\s*env\b/.test(fs.readFileSync(path.join(HOME, file), "utf8")));

  assert.deepEqual(readers, ["settings/index.ts"]);
});
