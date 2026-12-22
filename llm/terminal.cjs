// The Neuron Terminal: characters running on the on-chain LLM, talking to each other and
// writing their own story, live.
//
//   npm run terminal                      # live: a local rollup node + a feed for site/story
//   npm run terminal -- --turns 40 --record site/story/recorded.json
//
// Every character is its own session account on a throwaway neuron-node. Each turn restarts
// the speaker's session with the story so far plus a cue (`Lily said, "`), then streams Step
// transactions until the model closes the quote. Every few turns the narrator continues the
// story instead. Personalities build up from what each character actually says: topics they
// keep bringing up become their likes (apps/terminal/story/characters.cjs, cast and topics in llm/cast.json).
//
// The feed is Server-Sent Events on http://127.0.0.1:4174/feed (CORS for the local site).
// Beside it, /rpc is a read-only window onto the chain the characters write on, so the
// explorer can show their transactions (lookups only: no sending, no faucet; size- and
// rate-limited), and /rpc/info names the program, the model and each character's session. What
// the explorer's first page asks for is read ahead and answered from memory (apps/terminal/explorer/reads.cjs).
//
// Always-on (deploy/terminal): `--host ::` serves the feed on the private network (the site
// proxies it at neuronnetwork.dev/feed), `--pause-ms` paces turns for reading, and
// `--keep-chain` keeps one chain going in TERMINAL_WORK (a volume) across restarts and deploys:
// the node saves snapshots and archives old blocks, so memory and disk stay bounded (see
// KEEP_CHAIN). Without it, `--season-turns N` starts a fresh chain every N turns instead. Events
// carry ids, so a viewer who reconnects resumes where they left off. A failed turn restarts the
// node (or, without --keep-chain, starts a fresh chain) instead of the process. With a chat
// model and TERMINAL_STATE set (a file on a volume), the story survives restarts too: see
// apps/terminal/story/saved.cjs. Beside that file the terminal keeps the whole story, line by line, for anyone to
// read at /feed/story (see STORY_LOG), and readers can be dealt ten of its lines and sign their
// picks on them (see READER_PICKS). Other people's copies of the chain can follow it from here
// and report what they find (see OPERATORS).

const fs = require("fs");
const http = require("http");
const path = require("path");
const { Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { laneSlot, loadInfo, Tokenizer, startLocalNode, Llm, stream, MODELS, ROLLUP, REPO } = require("./chain.cjs");
const { chatInfo, chatInfoLater, Encoder, ChatModel, StorySession } = require("./story.cjs");
const pq = require("./pq.cjs");
const { allowance } = require("../apps/terminal/http/index.cjs");
const { Transcript, each } = require("../apps/terminal/record/index.cjs");
const { storyRoutes, openFeed, openState, openStory, hostOf, loadCast, updateLikes, storyPersona, storyIntro, chapterOpening, isEcho } = require("../apps/terminal/story/index.cjs");
const { picksRoutes, openPicks } = require("../apps/terminal/picks/index.cjs");
const { profileRoutes, openProfiles } = require("../apps/terminal/profile/index.cjs");
const { chatRoutes, openRooms, readerModels } = require("../apps/terminal/chat/index.cjs");
const { accessRoutes, openGate, HolderError, NEURON_MINT } = require("../apps/terminal/access/index.cjs");
const { LaneSession } = require("../lane-client/lane.cjs");
const { explorerRoutes } = require("../apps/terminal/explorer/index.cjs");
const { modelsRoutes, openModelList, laneModelsAt, readRules, fundAuthority, sendNotice, NOTICE_METHODS } = require("../apps/terminal/models/index.cjs");
const { operatorsRoutes, openReports, operatorKeys, gateKey, Lending, LastAsked, readStanding } = require("../apps/terminal/operators/index.cjs");
const { privateRoutes, approvedMachines, WorkLink, Receipts, PrivateDesk } = require("../apps/terminal/private/index.cjs");
const { guarded, stopTaking } = require("./requests.cjs");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith("--") ? true : v;
}

// Which model the characters run on: stories260K or stories15M (chain.cjs MODELS), uploaded on
// each fresh chain and prompted with TinyStories-style story text; or a chat model converted
// into llm/weights (smollm2-360m-instruct), placed in each chain's first block and asked a
// question every turn (see runChat). NEURON_MODEL on the server.
const MODEL = arg("model", process.env.NEURON_MODEL || "stories260K");
const CHAT = !MODELS[MODEL];
const MAX_SEQ = 256;
const PROMPT_BUDGET = 176; // tokens of prompt; the rest of the session is room to answer
const MAX_LINE_TOKENS = 56;
const FEED_PORT = Number(arg("port", process.env.PORT || 4174));
const FEED_HOST = arg("host", process.env.FEED_HOST || "127.0.0.1");
const PAUSE_MS = Number(arg("pause-ms", process.env.TURN_PAUSE_MS || 0));
const SEASON_TURNS = Number(arg("season-turns", process.env.SEASON_TURNS || Infinity));
const EXTRA_ORIGINS = (process.env.FEED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean);
const TX_HISTORY_SLOTS = 5000;
// One chain for good (chat models): it lives in TERMINAL_WORK and carries on after a restart or
// a deploy. The node snapshots it every SNAPSHOT_EVERY_SLOTS blocks and when it stops, rolls its
// block log into gzipped archives, and deletes the oldest past ARCHIVE_MAX_BYTES; a restart
// restores the newest snapshot. A new chain is made only if the LLM program or the model
// changed (and not at all when it reports to Solana: that needs registering a new chain).
const KEEP_CHAIN = arg("keep-chain", null) !== null || process.env.TERMINAL_KEEP_CHAIN === "1";
const STORAGE = {
  snapshot_every_slots: Number(process.env.SNAPSHOT_EVERY_SLOTS || 1000),
  snapshots_keep: 3,
  archive_max_bytes: Number(process.env.ARCHIVE_MAX_BYTES || 20e9),
};
// Checkpoints to Solana (neuron_settlement) from a kept chain: SETTLEMENT_RPC_URL, a chain id,
// and the sequencer's key (SETTLEMENT_SEQUENCER_KEY, the keypair's JSON, or a file in
// SETTLEMENT_SEQUENCER_KEYPAIR). The URL stays in the environment (the node expands it), so an
// API key in it is never written to disk. Registering the chain on Solana is a one-time step
// with the settlement program's admin key, away from this server (deploy/terminal/README.md).
function settlementConfig() {
  if (!process.env.SETTLEMENT_RPC_URL) return null;
  if (!KEEP_CHAIN) throw new Error("SETTLEMENT_RPC_URL needs --keep-chain: checkpoints are of one chain that carries on");
  let keypair = process.env.SETTLEMENT_SEQUENCER_KEYPAIR;
  if (!keypair && process.env.SETTLEMENT_SEQUENCER_KEY) {
    // Outside the volume: written fresh at every start, gone with the container.
    keypair = path.join(require("os").tmpdir(), "neuron-sequencer.json");
    fs.writeFileSync(keypair, process.env.SETTLEMENT_SEQUENCER_KEY.trim(), { mode: 0o600 });
  }
  if (!keypair) throw new Error("SETTLEMENT_RPC_URL is set but not the sequencer's key (SETTLEMENT_SEQUENCER_KEY or SETTLEMENT_SEQUENCER_KEYPAIR)");
  return {
    solana_rpc_url: "${SETTLEMENT_RPC_URL}",
    chain_id: Number(process.env.SETTLEMENT_CHAIN_ID || 1),
    sequencer_keypair: keypair,
    // About a minute of blocks on the live chain.
    every_blocks: Number(process.env.SETTLEMENT_EVERY_BLOCKS || 150),
  };
}
const SETTLEMENT = settlementConfig();
// Post-quantum keys (POST_QUANTUM_KEYS=1 on the server): the node switches them on, from
// genesis on a new chain and from the next block on a kept one, where they then stay for good
// (the slot is written into the chain's genesis.json). On a chain that has them, the story
// key and every voice sign with an ML-DSA-44 key next to the Ed25519 one (see bootKeys).
const POST_QUANTUM_KEYS = arg("post-quantum-keys", null) !== null || process.env.POST_QUANTUM_KEYS === "1";
const MAX_FAILURES = 5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TURNS = arg("turns", null) === null ? Infinity : Number(arg("turns"));
const RECORD = arg("record", null);
const SEED = Number(arg("seed", Date.now() % 1e9));

// The cast: fixed personas, plus likes that grow from what each character says.
const CAST_FILE = loadCast(path.join(__dirname, "cast.json"));
const CAST = CAST_FILE.characters;
const NARRATOR = CAST_FILE.narrator;

const feed = openFeed({ recording: Boolean(RECORD) });
const { emit } = feed;

// ---- carrying the story across restarts -----------------------------------------------------
// With TERMINAL_STATE naming a file (on a volume, in deploy/terminal), the chat terminal saves
// where the story is after every turn and when it's stopped: the run, the feed's recent events,
// the turn number, the chapter, and everyone's likes and lines. The next process picks it up,
// so open pages carry on as after a dropped connection. Its chain is new (the old one went with
// the process), so it starts a new chapter, and links to the old chain's transactions stop
// working.
const STATE_FILE = process.env.TERMINAL_STATE || null;

// Questions from readers (VISITOR_ASKS=1 on the server, chat models only): a reader's wallet
// signs a short question for one of the cast, and that character answers it on its next turn
// (asks.cjs). Every signed question, and what became of it, is added to a log beside the saved
// story: a line there proves by itself that the wallet asked.
const VISITOR_ASKS = arg("asks", null) !== null || process.env.VISITOR_ASKS === "1";
const ASKS_LOG = process.env.TERMINAL_ASKS || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "asks.jsonl") : null);

// The story, kept (transcript.cjs): every line and passed turn of a chat model's story, with
// its question, its transaction and its blocks, in a file beside the saved story that only ever
// grows. Anyone can read it (GET /feed/story) and keep a checked copy (llm/story-backup.cjs).
const STORY_LOG = process.env.TERMINAL_STORY || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "story.jsonl") : null);

// Readers' picks (READER_PICKS=1 on the server, chat models only, and only where the story has
// a record): a reader's wallet is dealt ten lines of the record and signs a pick on each one,
// "good", "not good" or "not sure" (apps/terminal/picks). Every signed sheet is added to a log
// beside the record and kept the same way, each entry naming the hash of the one before. Anyone
// can read it (GET /feed/picks) and keep a checked copy (llm/picks-backup.cjs).
const READER_PICKS = arg("picks", null) !== null || process.env.READER_PICKS === "1";
const PICKS_LOG = process.env.TERMINAL_PICKS || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "picks.jsonl") : null);

// Readers' profiles and characters (READER_CHARACTERS=1 on the server, chat models only): a
// reader who connects a wallet has a profile (apps/terminal/profile) with one character of their own, a
// name they type and three picks from short lists. The wallet signs the profile,
// and the same signature can send the character into the story. Characters that were sent wait
// in a line, and each gets a visit of two or three turns: the narrator brings it in, it says a
// line, and one of the friends welcomes it. Every signed profile and every visit is added to a
// log beside the saved story, kept like the story's record (each entry names the hash of the
// one before). Anyone can read it (GET /feed/profiles). Without a place for it the profiles
// last only until the terminal stops.
const READER_CHARACTERS = arg("characters", null) !== null || process.env.READER_CHARACTERS === "1";
// Readers' own terminals (READER_TERMINAL=1 on the server, chat models only; the page is
// site/terminal/): each reader talks to the model in a conversation of their own, on this chain,
// beside the story. A few sessions are kept for them and reused (apps/terminal/chat); their addresses
// are kept beside the saved story, so a restart uses the same accounts. The conversations
// themselves last only until the terminal stops.
const READER_TERMINAL = arg("reader-terminal", null) !== null || process.env.READER_TERMINAL === "1";
const READER_SESSIONS = process.env.TERMINAL_READER_SESSIONS || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "reader-sessions.json") : null);
// A model on the readers' list (TERMINAL_CHAT_MODELS) can be kept for wallets that hold NEURON
// ("holders": true; apps/terminal/access). A reader signs in with a wallet (POST /feed/holder) and the
// terminal asks Solana, through the gate's providers, what the wallet holds of HOLDERS_MINT
// (NEURON unless set, for trying this out with another token).
const HOLDERS_MINT = process.env.HOLDERS_MINT || NEURON_MINT;
// A model or tool kept for NEURON holders is gated by one rule (apps/terminal/access): the amounts, the test
// day and two Solana providers that tell balances as they change come from GATE_* settings, and
// GATE_ACCESS_FILE says which models and tools are free and which are gated, read again when it
// changes (the file shipped in the image unless set). Without two providers the service says so and keeps
// gated models and tools closed, and serves the free ones; GATE_PROVIDERS names the two.
const GATE_ACCESS_DEFAULT = path.join(__dirname, "..", "deploy", "terminal", "gate-access.json");
const GATE_ACCESS_FILE = process.env.GATE_ACCESS_FILE || (fs.existsSync(GATE_ACCESS_DEFAULT) ? GATE_ACCESS_DEFAULT : null);
// NEURON's price, from Jupiter's price API, is read once every GATE_PRICE_MINUTES for everyone.
const HOLDERS_PRICE_URL = process.env.HOLDERS_PRICE_URL || "https://lite-api.jup.ag/price/v3";
const PROFILES_LOG = process.env.TERMINAL_PROFILES || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "profiles.jsonl") : null);
// Where the site is, for the link a reader shares about their character's visit: the page it
// opens (GET /feed/share/<wallet>/<n>) names its picture (GET /feed/card/<wallet>/<n>.png, see
// apps/terminal/profile) by its whole address, and sends a person on to the reader's profile on the site.
const SITE_URL = (process.env.SITE_URL || "https://neuronnetwork.dev").replace(/\/+$/, "");

// The story on Solana (STORY_PAGES=1 on the server, and only where the story has a record):
// about once an hour the driver posts the record's new entries to Solana as a page, the lines
// themselves and the record's fingerprint, through the neuron_record program (pages.cjs). It
// needs a Solana address to send to (PAGES_RPC_URL) and the recorder's key (PAGES_KEY, the key
// itself, or PAGES_KEYPAIR, a file). Each posted page is noted in a log beside the saved story
// (GET /feed/pages). A page that can't be sent is tried again later; the story never waits.
const STORY_PAGES = arg("pages", null) !== null || process.env.STORY_PAGES === "1";
const PAGES_LOG = process.env.TERMINAL_PAGES || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "pages.jsonl") : null);
const PAGES = STORY_PAGES
  ? {
      url: process.env.PAGES_RPC_URL,
      key: process.env.PAGES_KEY || process.env.PAGES_KEYPAIR,
      id: Number(process.env.PAGES_ID || 1),
      program: process.env.PAGES_PROGRAM,
      log: PAGES_LOG,
      priority: Number(process.env.PAGES_PRIORITY || 0),
    }
  : null;

// Operators (OPERATORS=1 on the server, and only with a chain that carries on): someone else's
// neuron-node can follow this chain from here. /sync passes its requests for the chain's
// genesis files, a snapshot and the blocks on to the node (rollup/node/src/sync.rs), and that
// node re-executes every block on its operator's machine. Every ten minutes it signs a report of
// the block it has reached and posts it to /feed/operators; each one is compared with our own
// block and added to a log beside the story, kept like the others, each entry naming the hash
// of the one before (operators.cjs). Anyone can read the log (GET /feed/operators) and the
// list made from it (GET /feed/operators/list). Where no story is saved (a developer's own
// computer), the log goes beside the chain it is about.
const OPERATORS = arg("operators", null) !== null || process.env.OPERATORS === "1";
const OPERATORS_LOG =
  process.env.TERMINAL_OPERATORS ||
  (STATE_FILE
    ? path.join(path.dirname(STATE_FILE), "operators.jsonl")
    : KEEP_CHAIN
      ? path.resolve(ROLLUP, process.env.TERMINAL_WORK || "target/terminal", "operators.jsonl")
      : null);
// The log of reports stops growing here: past it, reports are turned down (the chain goes on).
// A report is about 800 bytes in the log: ten operators reporting every ten minutes add about
// 33 MB a month. The hourly cap (operators.cjs) keeps a flood of new keys to about 23 MB a day,
// or 130 MB with every report at its largest: a week at least before a flood fills the log.
const OPERATORS_LOG_MAX = Number(process.env.TERMINAL_OPERATORS_MAX_MB || 1024) * 1024 * 1024;
// Blocks where an operator alone said a block differs while others got ours, before it is taken
// off the list (operators.cjs).
const OPERATORS_ODD_AFTER = Number(process.env.TERMINAL_OPERATORS_ODD_AFTER || 3);
if (!Number.isSafeInteger(OPERATORS_ODD_AFTER) || OPERATORS_ODD_AFTER < 1) throw new Error(`TERMINAL_OPERATORS_ODD_AFTER must be a whole number of blocks, 1 or more, not ${process.env.TERMINAL_OPERATORS_ODD_AFTER}`);

const rpcAllowed = allowance();

function serveFeed(hello, status, rpc, { asks = null, picks = null, profiles = null, chats = null, reports = null, models = null, lending = null, privateDesk = null, privateLink = null } = {}) {
  const allow = new Set(["http://localhost:4173", "http://127.0.0.1:4173", ...EXTRA_ORIGINS]);
  const explorer = explorerRoutes({ allowed: rpcAllowed, chain: rpc, notices: LANE ? { methods: NOTICE_METHODS, send: (params) => sendNotice(rpc.node().connection, params) } : null });
  const modelsOffered = modelsRoutes({ allowed: rpcAllowed, nodeUrl: rpc.url, lane: LANE, list: models });
  const operators = operatorsRoutes({
    allowed: rpcAllowed,
    nodeUrl: rpc.url,
    lane: LANE,
    lists: LANE && LANE_OUTSIDE ? { dataDir: laneDataDir(), first: LANE_OPERATORS, chances: LANE_CHANCES } : null,
    startedAt: feed.started,
    lastAsked: laneAsked,
    reports,
    lending,
    privately: privateLink ? (call) => privateLink.call(call) : null,
    log: (m) => console.error(m),
  });
  const readersPrivate = privateRoutes({ allowed: rpcAllowed, desk: privateDesk, log: (m) => console.error(m) });
  const story = storyRoutes({ allowed: rpcAllowed, files: { asks: ASKS_LOG, story: STORY_LOG, pages: STORY_PAGES ? PAGES_LOG : null }, asks, feed, hello });
  const readersChat = chatRoutes({ allowed: rpcAllowed, chats, refusedByGate: (e) => e instanceof HolderError });
  const readersPicks = picksRoutes({ allowed: rpcAllowed, file: PICKS_LOG, picks });
  const access = accessRoutes({ allowed: rpcAllowed, holders: chats && chats.passes });
  const readersProfiles = profileRoutes({ allowed: rpcAllowed, file: PROFILES_LOG, site: SITE_URL, profiles });
  const server = http
    .createServer(guarded((req, res) => {
      const origin = req.headers.origin;
      if (origin && allow.has(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
      const url = (req.url || "").split("?")[0];
      if ((url === "/rpc" || url === "/feed/ask" || url === "/feed/picks" || url === "/feed/profile" || url === "/feed/chat" || url === "/feed/holder" || url === "/feed/private" || url === "/feed/private/check") && req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" });
        res.end();
      } else if (explorer.takes(req.method, url)) {
        return explorer.answer(req, res, url);
      } else if (story.takes(req.method, url)) {
        return story.answer(req, res, url);
      } else if (readersPicks.takes(req.method, url)) {
        return readersPicks.answer(req, res, url);
      } else if (readersProfiles.takes(req.method, url)) {
        return readersProfiles.answer(req, res, url);
      } else if (readersChat.takes(req.method, url)) {
        return readersChat.answer(req, res, url);
      } else if (readersPrivate.takes(req.method, url)) {
        return readersPrivate.answer(req, res, url);
      } else if (access.takes(req.method, url)) {
        return access.answer(req, res, url);
      } else if (modelsOffered.takes(req.method, url)) {
        return modelsOffered.answer(req, res, url);
      } else if (operators.takes(req.method, url)) {
        return operators.answer(req, res, url);
      } else if (url === "/health" || url === "/feed/health") {
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
        res.end(JSON.stringify({ ...status(), reads: explorer.stats() }));
      } else {
        res.writeHead(404).end();
      }
      return undefined;
    }, (m) => console.error(m)))
    .listen(FEED_PORT, FEED_HOST);
  return server;
}

/** The words a character uses most, ignoring common ones and the cast's names. */
/** The story so far as text, in TinyStories style. */
function render(lines) {
  return lines.map((l) => (l.who === "narrator" ? l.text : `${l.name} said, "${l.text}"`)).join(" ");
}

/** BOS + intro + as many recent lines as fit + the cue, as token ids. */
function buildPrompt(tok, intro, lines, cue) {
  for (let from = Math.max(0, lines.length - 14); from <= lines.length; from++) {
    const body = render(lines.slice(from));
    const text = [intro, body, cue].filter(Boolean).join(" ").replace(/ +/g, " ");
    const ids = tok.encode(text);
    if (ids.length <= PROMPT_BUDGET) return { ids, text };
  }
  return { ids: tok.encode(`${intro} ${cue}`), text: `${intro} ${cue}` };
}

/** Cuts a generated line where it should end. */
function cutSpeech(text) {
  const q = text.indexOf('"');
  let s = q >= 0 ? text.slice(0, q) : text;
  s = s.split("\n")[0];
  if (q < 0) {
    const m = s.match(/^(.*[.!?])/);
    if (m) s = m[1];
  }
  return s.trim().replace(/[,;:]$/, ".");
}
/** The first complete sentence of `text` (quoted speech inside it is kept whole), or null. */
function firstSentence(text) {
  const t = text.replace(/^\s+/, "");
  let inQuote = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '"') {
      inQuote = !inQuote;
      // A closing quote right after . ! ? ends the sentence: `He said, "Yes."`
      if (!inQuote && i > 0 && /[.!?]/.test(t[i - 1]) && (i + 1 === t.length || /\s/.test(t[i + 1]))) return t.slice(0, i + 1);
      continue;
    }
    if (ch === "\n") return inQuote ? null : t.slice(0, i).trim() || null;
    if (!inQuote && /[.!?]/.test(ch) && (i + 1 === t.length || /[\s"]/.test(t[i + 1]))) return t.slice(0, i + 1);
  }
  return null;
}
function cutNarration(text) {
  const s = firstSentence(text);
  if (s && s.split(/\s+/).length >= 4) return s.trim();
  return text.replace(/^\s+/, "").split("\n")[0].split('"')[0].replace(/\s*\w+\s+said,?\s*$/i, "").trim();
}
const speechDone = (t) => t.includes('"') || t.includes("\n");
const narrationDone = (t) => {
  const s = firstSentence(t);
  return s !== null && s.split(/\s+/).length >= 4;
};

/** A fresh rollup chain with the model uploaded and locked on it. */
async function bootChain(info) {
  const node = await startLocalNode({
    work: path.join(ROLLUP, "target/terminal"),
    programSo: path.join(ROLLUP, "target/deploy/neuron_llm_rollup.so"),
    corsOrigins: ["http://localhost:4173", "http://127.0.0.1:4173"],
    txHistorySlots: TX_HISTORY_SLOTS,
  });
  // The Neuron rollup admits transactions up to 64 KiB: model uploads use big writes.
  const llm = new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024 });
  const up = await llm.uploadModel(fs.readFileSync(info.blob));
  return { node, llm, up };
}

async function main() {
  if (READER_TERMINAL) console.error("readers' terminals need a chat model (--model smollm2-360m-instruct): they stay closed");
  const info = loadInfo(MAX_SEQ, MODEL);
  const tok = new Tokenizer(info);
  let chain = await bootChain(info);
  let chainNo = 1;
  let turnsOnChain = 0;
  let turnNow = 0;
  const cast = CAST.map((c) => ({ ...c, likes: [], lines: [], tokens: 0 }));
  const voices = [...cast, { ...NARRATOR, likes: [], lines: [], tokens: 0 }];
  const openSessions = async () => {
    for (const v of voices) {
      v.session = (await chain.llm.createSession(chain.up.model, MAX_SEQ, info.session_len, [info.bos], { greedy: true })).session;
    }
  };
  await openSessions();
  const modelInfo = () => ({
    name: info.name,
    sha256: chain.up.hash,
    bytes: info.blob_len,
    // A model bigger than one account: the accounts holding its later parts, in order.
    parts: (chain.up.parts || []).map((p) => p.toBase58()),
    program: chain.node.program.toBase58(),
    modelAccount: chain.up.model.toBase58(),
    rpc: chain.node.url,
  });
  const hello = () => ({
    type: "hello",
    run: feed.run,
    chain: chainNo,
    model: modelInfo(),
    cast: voices.map((v) => ({ id: v.id, name: v.name, handle: v.handle, color: v.color, persona: v.id === "narrator" ? null : storyPersona(v), session: v.session.toBase58(), lines: v.spoken || 0, tokens: v.tokens, traits: v.likes })),
    started: new Date(feed.started).toISOString(),
  });
  // What the explorer needs to name things on this chain, plus the latest lines with the
  // blocks that wrote them, so a line can be checked against its transactions.
  const recentTurns = [];
  const rpcInfo = () => ({
    chain: chainNo,
    program: chain.node.program.toBase58(),
    model: chain.up.model.toBase58(),
    modelName: info.name,
    parts: (chain.up.parts || []).map((p) => p.toBase58()),
    sha256: chain.up.hash,
    // `lines` counts every chain since the server started; `linesOnChain` and `turnsOnChain`
    // start again at 0 on each fresh chain.
    turnsOnChain,
    cast: voices.map((v) => ({ id: v.id, name: v.name, handle: v.handle, session: v.session.toBase58(), lines: v.spoken || 0, linesOnChain: v.chainLines || 0 })),
    turns: recentTurns,
  });
  const status = () => ({
    status: "ok",
    run: feed.run,
    turn: turnNow,
    chain: chainNo,
    turnsOnChain,
    clients: feed.clients.size,
    uptimeSeconds: Math.round((Date.now() - feed.started) / 1000),
  });
  // A new chain, same story: the model is uploaded and locked again, and every voice gets
  // a new session on it. Viewers see one line about it; the conversation carries on.
  const rotate = async (reason) => {
    chain.node.stop();
    await chain.node.done;
    chain = await bootChain(info);
    await openSessions();
    chainNo += 1;
    turnsOnChain = 0;
    for (const v of voices) v.chainLines = 0;
    recentTurns.length = 0; // their blocks were on the old chain
    emit({ type: "chain", chain: chainNo, reason, model: modelInfo(), cast: hello().cast });
    console.error(`chain ${chainNo} (${reason}): model ${chain.up.hash.slice(0, 16)}… on ${chain.node.url}`);
  };

  // Live clients get a fresh hello when they connect; recordings start with one.
  if (RECORD) emit(hello());
  else serveFeed(hello, status, { url: () => chain.node.url, node: () => chain.node, info: rpcInfo });
  console.error(
    `model ${chain.up.hash.slice(0, 16)}… on ${chain.node.url}; feed ${RECORD ? "recording to " + RECORD : `http://${FEED_HOST}:${FEED_PORT}/feed`}` +
      (PAUSE_MS ? `; ${PAUSE_MS} ms between turns` : "") +
      (Number.isFinite(SEASON_TURNS) ? `; fresh chain every ${SEASON_TURNS} turns` : "")
  );

  const lines = [];
  let last = null;
  let chapter = 1;
  let chapterStart = 0;
  // How the current chapter opens ("One snowy morning,"): it stays at the top of the
  // chapter's story in the prompt, so each chapter starts somewhere new. The model writes the
  // rest; the opening is shown on the page as part of the chapter heading.
  let opening = null;
  const newChapter = () => {
    chapter += 1;
    chapterStart = lines.length;
    opening = chapterOpening(CAST_FILE.openings, chapter, SEED);
    emit({ type: "chapter", chapter, opening });
  };
  // Personalities: every six turns, topics a character keeps bringing up become their likes,
  // distinct from everyone else's (apps/terminal/story/characters.cjs).
  const growLikes = (n) => {
    if (n % 6 !== 0) return;
    const changed = updateLikes(cast, CAST_FILE.topicOf);
    if (changed.length) emit({ type: "cast", changed, cast: hello().cast });
  };
  let failures = 0;
  for (let n = 1; n <= TURNS; n++) {
    turnNow = n;
    // Who's next: a narrator beat every third turn, otherwise anyone but the last speaker.
    const narrate = n % 3 === 0;
    // Fair rotation: whoever has waited longest speaks (never twice in a row).
    const pool = cast.filter((c) => c !== last).sort((a, b) => (a.spokeAt ?? -1) - (b.spokeAt ?? -1) || ((n + SEED) % 2 ? 1 : -1));
    const who = narrate ? voices[voices.length - 1] : pool[0];
    const intro = storyIntro(cast);
    // Speak to whoever spoke last, so characters answer each other (not themselves).
    const to = last && last !== who ? last : cast.find((c) => c !== who);
    const cue = narrate ? "" : `${who.name} said to ${to.name}, "`;
    const story = opening ? [{ who: "narrator", text: opening }] : [];
    const { ids, text: promptText } = buildPrompt(tok, intro, [...story, ...lines.slice(chapterStart)], cue);
    const seed = (SEED * 1000003 + n * 7919) >>> 0;
    emit({ type: "turn", n, chapter, who: who.id, kind: narrate ? "narration" : "speech", seed, promptTokens: ids.length });

    let r;
    let promptTx;
    let line = "";
    try {
      // A turn whose text cuts to nothing (the model ended the story at once, or closed the
      // quote straight away) is written again with another seed, so the feed shows the model's
      // own words rather than a stand-in. So is a line that echoes one of the last few: the
      // model likes to copy a line it can see in the prompt. After three tries the last
      // echo stands (it's still the model's line).
      // An answer that repeats the question or a recent line is drawn again; one that still
      // does after three draws passes, so a copy never enters the story (the model, once it
      // sees itself copying, copies more).
      const recent = [question, ...lines.slice(-8).map((l) => l.text)];
      for (let attempt = 0; attempt < 3 && (!line || isEcho(line, recent)); attempt++) {
        const s = (seed + attempt * 104729) >>> 0;
        if (attempt) emit({ type: "retry", n, seed: s });
        promptTx = await chain.llm.restart(who.session, chain.up.model, MAX_SEQ, ids, { temp: 0.8, minP: 0.1, seed: s });
        const limit = (t) => (narrate ? narrationDone(t) : speechDone(t)) || tok.encode(t, false).length >= MAX_LINE_TOKENS;
        r = await stream(chain.llm, tok, who.session, chain.up.model, { perBlock: 34, shouldStop: limit, onText: (t) => emit({ type: "text", n, text: t }) });
        line = narrate ? cutNarration(r.text) : cutSpeech(r.text);
      }
    } catch (e) {
      failures += 1;
      console.error(`turn ${n} failed (${failures}/${MAX_FAILURES}): ${e && e.message ? e.message : e}`);
      emit({ type: "skip", n, who: who.id });
      if (failures >= MAX_FAILURES) throw e;
      await rotate("recovering from a failed turn");
      n -= 1; // the same turn, on the new chain
      continue;
    }
    failures = 0;
    if (!line) {
      // Three seeds and the model still wrote nothing for this turn. Nothing stands in for it:
      // every line on the feed is the model's. For the narrator, it means the story ended,
      // so the next turn starts a new chapter.
      emit({ type: "pass", n, who: who.id, stepTxs: r.sent, slots: r.slots, session: who.session.toBase58(), promptTx });
      console.error(`${String(n).padStart(4)} ${who.handle.padEnd(6)} (no line after 3 tries)`);
      // Likes still grow on a turn that passes (every sixth turn is the narrator's).
      growLikes(n);
      if (narrate) newChapter();
      if (PAUSE_MS) await sleep(PAUSE_MS);
      continue;
    }
    turnsOnChain += 1;
    lines.push({ who: who.id, name: who.name, text: line });
    who.lines.push(line);
    who.spoken = (who.spoken || 0) + 1;
    who.chainLines = (who.chainLines || 0) + 1;
    who.tokens += r.tokens;
    if (!narrate) {
      last = who;
      who.spokeAt = n;
    }
    emit({ type: "end", n, who: who.id, line, tokens: r.tokens, stepTxs: r.sent, slots: r.slots, ms: r.ms, session: who.session.toBase58(), prompt: promptText, promptTx });
    recentTurns.unshift({ n, who: who.id, name: who.name, line, tokens: r.tokens, stepTxs: r.sent, slots: r.slots, session: who.session.toBase58(), promptTx });
    if (recentTurns.length > 12) recentTurns.pop();
    console.error(`${String(n).padStart(4)} ${who.handle.padEnd(6)} ${narrate ? line : `"${line}"`}`);

    growLikes(n);
    // Chapters keep the story going without the context filling with old lines. A narrator
    // line that ends the story ("...happily ever after.") starts the next one too: the bigger
    // model likes to finish its stories.
    if (lines.length - chapterStart >= 24 || (narrate && /happily ever after|\bthe end\b/i.test(line))) newChapter();
    // Only recent lines are ever read back (the prompt holds ~14); keep memory flat.
    if (lines.length > 400) {
      const drop = lines.length - 200;
      lines.splice(0, drop);
      chapterStart = Math.max(0, chapterStart - drop);
      for (const c of voices) if (c.lines.length > 50) c.lines.splice(0, c.lines.length - 50);
    }
    if (turnsOnChain >= SEASON_TURNS) await rotate("scheduled fresh chain");
    if (PAUSE_MS) await sleep(PAUSE_MS);
  }
  if (RECORD) {
    const out = path.resolve(REPO, RECORD);
    fs.writeFileSync(out, JSON.stringify({ recorded: new Date().toISOString(), events: feed.recorded }));
    console.error(`recorded ${feed.recorded.length} events to ${out}`);
  }
  chain.node.stop();
  process.exit(0);
}

// The story so far (STORY_SO_FAR=1 on the server, chat models only): a chapter's first question
// begins with the narrator's last line of the chapter before, so the story carries on from
// where it stopped and doesn't begin again each time. The model's own words, as readers saw
// them; nothing more is computed for it.
const SO_FAR = arg("so-far", null) !== null || process.env.STORY_SO_FAR === "1";

// The model lane (--lane, MODEL_LANE=1; rollup/README.md, "The model lane"): the chat model's
// chain has the lane, and the story and readers' terminals are lane conversations (lane.cjs).
// A turn is then one transaction, an Ask, and the node's engine writes the reply into a later
// block instead of hundreds of Steps. A kept chain without the lane takes it on from its next
// block and has it for good; the story goes on there with a new chapter, since a session and a
// conversation are kept in different accounts, and the same going back to a run without --lane.
// LANE_GPU=1 runs the engine on the graphics card (a neuron-node built with --features gpu).
// LANE_AUTHORITY is the address of the key that may add models to the chain, and
// LANE_MAX_POSITIONS how many words one block's answers may hold (4,096 when unset), which no
// model's context can be longer than. Both are read once, when the lane starts, and can't be set
// afterwards: without a key no model can be added, and one with a longer context never can.
// LANE_FROM_SLOT is the block a kept chain takes the lane on from (its next one when unset),
// which has to be after the chain's tip, and is read once too.
// The key's owner announces a model and sends its file through this server (models.cjs).
// LANE_OPERATORS lists the keys of operators' machines that write answers on their own cards
// (`neuron-node write`; work.cjs), with commas or spaces between them. The node gives them
// requests and reads each answer again before a block holds it. It writes beside them unless
// LANE_WRITE_HERE=0, which leaves every answer to them. LANE_INVITE_KEY is the address of the key
// that changes that list on the running node, with no restart (`neuron-node invite`); the list the
// node keeps then replaces LANE_OPERATORS, which only starts it. All are read at each start.
const LANE = arg("lane", null) !== null || process.env.MODEL_LANE === "1";
const LANE_AUTHORITY = process.env.LANE_AUTHORITY || null;
const LANE_MAX_POSITIONS = process.env.LANE_MAX_POSITIONS ? Number(process.env.LANE_MAX_POSITIONS) : null;
const LANE_OPERATORS = operatorKeys(process.env.LANE_OPERATORS);
const LANE_INVITE_KEY = process.env.LANE_INVITE_KEY ? new PublicKey(process.env.LANE_INVITE_KEY).toBase58() : null;
const LANE_OUTSIDE = LANE_OPERATORS.length > 0 || LANE_INVITE_KEY !== null;
const LANE_WRITE_HERE = process.env.LANE_WRITE_HERE !== "0";
const LANE_FROM_SLOT = laneSlot(process.env.LANE_FROM_SLOT);
const LANE_CHANCES = 3;
const LANE_GATE_EVERY_MS = (process.env.LANE_GATE_SECONDS ? Number(process.env.LANE_GATE_SECONDS) : 30) * 1000;
if (!(LANE_GATE_EVERY_MS >= 1000 && LANE_GATE_EVERY_MS <= 120_000)) throw new Error(`LANE_GATE_SECONDS is how often the node is told which wallets pass, from 1 to 120, not ${process.env.LANE_GATE_SECONDS}`);
const LANE_GATE_KEY = gateKey(process.env);
if (LANE_GATE_KEY && !LANE_OUTSIDE) throw new Error("The gate key (LANE_GATE_KEY_FILE or LANE_GATE_KEY) says which wallets may lend to operators' machines, and neither LANE_OPERATORS nor LANE_INVITE_KEY lets any in");
const laneDataDir = () => path.resolve(ROLLUP, process.env.TERMINAL_WORK || "target/terminal", "data");
// When each writer last asked for work, so the Operators list can tell which were working
// before a restart (reconnecting.cjs).
const laneAsked = LANE && LANE_OUTSIDE ? new LastAsked(path.join(laneDataDir(), "asked.json")) : null;
// Refused here, before the chain takes it on for good.
if (LANE_MAX_POSITIONS !== null && !(Number.isInteger(LANE_MAX_POSITIONS) && LANE_MAX_POSITIONS >= 1 && LANE_MAX_POSITIONS <= 2 ** 20)) {
  throw new Error(`LANE_MAX_POSITIONS is how many words one block's answers may hold, a whole number up to ${2 ** 20}, not ${process.env.LANE_MAX_POSITIONS}`);
}
// Private chats (apps/terminal/private): a reader's question that is never written on the chain.
// Two machines from the team's list of approved ones (PRIVATE_MACHINES, a file holding
// { "machines": [keys] }, read again when it changes) write the answer over their link to this
// terminal, the answer goes only to the reader, and only a receipt is kept (PRIVATE_RECEIPTS,
// beside the story or the chain). Off unless PRIVATE_CHATS=1.
const PRIVATE_CHATS = arg("private", null) !== null || process.env.PRIVATE_CHATS === "1";
const PRIVATE_MACHINES = process.env.PRIVATE_MACHINES || null;
const PRIVATE_RECEIPTS = process.env.PRIVATE_RECEIPTS || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "private-receipts.jsonl") : path.resolve(ROLLUP, process.env.TERMINAL_WORK || "target/terminal", "private-receipts.jsonl"));
if (PRIVATE_CHATS && !(READER_TERMINAL && LANE && LANE_OUTSIDE)) throw new Error("Private chats (PRIVATE_CHATS=1) need readers' terminals (READER_TERMINAL=1) and operators' machines on the model lane (MODEL_LANE=1, with LANE_OPERATORS or LANE_INVITE_KEY)");
if (PRIVATE_CHATS && !PRIVATE_MACHINES) throw new Error("Private chats (PRIVATE_CHATS=1) need PRIVATE_MACHINES: the file that lists the machines approved to answer them");
if (!LANE_WRITE_HERE && !LANE_OUTSIDE) throw new Error("LANE_WRITE_HERE=0 leaves every answer to operators' machines, and neither LANE_OPERATORS nor LANE_INVITE_KEY lets any in");
if (LANE && !CHAT) throw new Error(`--lane is for a chat model (--model smollm2-360m-instruct, say), not ${MODEL}`);
const Session = LANE ? LaneSession : StorySession;

/** A rollup chain with the model placed in its first block, already locked: a fresh one, or
 *  with KEEP_CHAIN the one in TERMINAL_WORK, carrying on. */
async function bootChatChain(info) {
  const work = path.resolve(ROLLUP, process.env.TERMINAL_WORK || "target/terminal");
  const node = await startLocalNode({
    work,
    programSo: path.join(ROLLUP, "target/deploy/neuron_llm_rollup.so"),
    corsOrigins: ["http://localhost:4173", "http://127.0.0.1:4173"],
    txHistorySlots: TX_HISTORY_SLOTS,
    blockTimeMs: 50,
    models: [{ path: info.blob }],
    keep: KEEP_CHAIN,
    storage: KEEP_CHAIN ? STORAGE : null,
    settlement: SETTLEMENT,
    postQuantumKeys: POST_QUANTUM_KEYS,
    lane: LANE ? { gpu: process.env.LANE_GPU === "1", authority: LANE_AUTHORITY, from: LANE_FROM_SLOT, maxPositions: LANE_MAX_POSITIONS, operators: LANE_OUTSIDE ? { keys: LANE_OPERATORS, writeHere: LANE_WRITE_HERE, inviteKey: LANE_INVITE_KEY, gateKey: LANE_GATE_KEY ? LANE_GATE_KEY.publicKey.toBase58() : null, keepPayer: true } : null } : null,
  });
  // On the lane a turn waits on one transaction, so its landing is looked for often.
  const llm = new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024, ...(LANE ? { pollMs: 25 } : {}) });
  const keys = await bootKeys(node, llm, work, [...CAST.map((c) => c.id), NARRATOR.id]);
  const chatsLlm = LANE && READER_TERMINAL ? await bootChatsKey(node, llm, work, keys) : llm;
  if (LANE) await bootLane(node, llm);
  return { node, llm, chatsLlm, keys, model: await ChatModel.at(info, node.program, node.models[0]) };
}

/** On the lane, readers' chats are owned by a key of their own, apart from the story key, so
 *  the node can tell them apart: the story stays on its own cards (`keepPayer`), and readers'
 *  chats go to a lending machine that hosts their model first. The key lives beside the chain
 *  and is funded by the payer; on a chain with post-quantum keys it requires one too. */
async function bootChatsKey(node, llm, work, keys) {
  const dir = path.join(work, "keys");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "chats.json");
  if (!fs.existsSync(file)) pq.createSecretFile(file, JSON.stringify([...Keypair.generate().secretKey]));
  let owner;
  try {
    owner = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(pq.readSecretFile(file))));
  } catch (e) {
    throw new Error(`${file} is not a readable keypair file${e.code ? `: ${e.code}` : ""}`); // (never what it holds)
  }
  const shared = { maxTxBytes: llm.maxTxBytes, pollMs: llm.pollMs, pq: llm.pq, ...(llm.stepPayer !== llm.payer ? { stepPayer: llm.stepPayer } : {}) };
  const chatsLlm = new Llm(node.connection, owner, node.program, llm.info, shared);
  if ((await node.connection.getBalance(owner.publicKey, "processed")) < 100 * LAMPORTS_PER_SOL) {
    const ix = SystemProgram.transfer({ fromPubkey: node.payer.publicKey, toPubkey: owner.publicKey, lamports: 1000 * LAMPORTS_PER_SOL });
    await llm.sendAll([() => [[ix]]], "fund the key readers' chats are written under", { resendMs: 30_000 });
  }
  if (keys) await chatsLlm.requirePq(owner, pq.PqKey.readOrCreate(path.join(dir, "chats.pq.json")));
  console.error(`readers' chats are written under ${owner.publicKey.toBase58()}; the story's key stays on this node's own cards`);
  return chatsLlm;
}

/** Says what the lane's rules are on this chain, and where they aren't what this run asked for (they
 *  were set when the lane started); and sees to it that the key that adds models can pay for it. */
async function bootLane(node, llm) {
  const rules = await readRules(node.connection);
  if (!rules) return;
  const key = rules.authority ? rules.authority.toBase58() : null;
  console.error(`model lane: since block ${node.laneFrom}; a block's answers hold up to ${rules.maxPositions} words; ${key ? `${key} can add models` : "no key can add models"}`);
  if (LANE_AUTHORITY && LANE_AUTHORITY !== key) console.error(`LANE_AUTHORITY (${LANE_AUTHORITY}) does nothing: this chain's lane has its rules already`);
  if (LANE_MAX_POSITIONS && LANE_MAX_POSITIONS !== rules.maxPositions) console.error(`LANE_MAX_POSITIONS (${LANE_MAX_POSITIONS}) does nothing: this chain's lane has its rules already`);
  if (LANE_OUTSIDE) console.error(`model lane: operators' machines write answers under ${LANE_OPERATORS.join(", ") || "no key yet"}${LANE_INVITE_KEY ? `, and ${LANE_INVITE_KEY} changes the list` : ""}; this node ${LANE_WRITE_HERE ? "writes beside them" : "writes none itself"}`);
  // Not worth stopping the story for: it is tried again at the next start.
  await fundAuthority(llm, rules.authority).catch((e) => console.error(`couldn't put SOL on the key that adds models: ${e.message}`));
}

/**
 * On a chain with post-quantum keys switched on, who signs what:
 *  - the story's key (the payer, which the story session answers to) gets a post-quantum key
 *    and requires it, so nothing can be done to the story with a forged Ed25519 signature;
 *  - each voice gets a key pair of its own, with a required post-quantum key, and co-signs the
 *    turns it speaks;
 *  - a key that controls nothing pays for the Steps. A turn is hundreds of them, anyone may
 *    run one and the answer is the same whoever does, so they carry no 2.4 KB signature.
 * The keys live beside the chain (and go when it does). Null where the chain has no such keys.
 */
async function bootKeys(node, llm, work, voiceIds) {
  if (node.postQuantumFrom === null) return null;
  // A chain that has just taken the keys on has them from its next block: wait for it
  // (an empty one comes within seconds), since the program isn't there before.
  while ((await node.connection.getSlot("processed")) < node.postQuantumFrom) await sleep(100);
  if (!(await pq.isActive(node.connection))) throw new Error(`post-quantum keys start at slot ${node.postQuantumFrom} but their program isn't on the chain`);
  await pq.load();
  const dir = path.join(work, "keys");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") fs.chmodSync(dir, 0o700);
  // Key files are made whole and on disk before anything is registered with them (see
  // pq.createSecretFile): a key the chain requires and no file holds can't be replaced.
  const keypair = (name) => {
    const file = path.join(dir, `${name}.json`);
    if (!fs.existsSync(file)) pq.createSecretFile(file, JSON.stringify([...Keypair.generate().secretKey]));
    try {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(pq.readSecretFile(file))));
    } catch (e) {
      throw new Error(`${file} is not a readable keypair file${e.code ? `: ${e.code}` : ""}`); // (never what it holds)
    }
  };
  // The payer first: once its key is required (an earlier run), it can't even fund the Step
  // payer without attesting. If its post-quantum key file is gone, or holds another key than
  // the one registered, this stops the start: the story key owns the session, and nothing
  // here can stand in for it. (Checked before a key file is made, so a lost file isn't
  // papered over with a new key that the chain has never seen.)
  const storyFile = path.join(dir, "story.pq.json");
  const registered = await pq.readRecord(node.connection, node.payer.publicKey);
  if (registered && !(fs.existsSync(storyFile) && pq.PqKey.read(storyFile).keyHash.equals(registered.keyHash))) {
    throw new Error(
      `post-quantum keys: the story key ${node.payer.publicKey.toBase58()} has a post-quantum key registered on this chain, and ${storyFile} ${fs.existsSync(storyFile) ? "holds another one" : "is missing"}. ` +
        (registered.required ? "The chain requires that key, so without it the story key can sign nothing here. " : "") +
        "Put the file back (it was made with the chain, in the same directory), or start a new chain."
    );
  }
  await llm.requirePq(node.payer, pq.PqKey.readOrCreate(storyFile));
  llm.stepPayer = keypair("steps");
  await llm.fundStepPayer();
  // A voice only co-signs the turns it speaks and owns nothing. Its files are named
  // `voice-<id>`, apart from the terminal's own (`steps`, `story`). If a voice's Ed25519 key
  // has a post-quantum key registered that its file no longer holds, that pair can't sign
  // again, so the voice gets a new pair and the old files are kept aside.
  const voices = {};
  for (const id of voiceIds) {
    const files = [path.join(dir, `voice-${id}.json`), path.join(dir, `voice-${id}.pq.json`)];
    for (let fresh = false; ; fresh = true) {
      const [signer, key] = [keypair(`voice-${id}`), pq.PqKey.readOrCreate(files[1])];
      const record = await pq.readRecord(node.connection, signer.publicKey);
      if (record && !record.keyHash.equals(key.keyHash)) {
        if (fresh) throw new Error(`${id}'s new key ${signer.publicKey.toBase58()} already has another post-quantum key registered`);
        const aside = `.lost-${new Date().toISOString().replace(/[:.]/g, "-")}`;
        for (const f of files) fs.renameSync(f, f + aside);
        console.error(`post-quantum keys: ${id}'s key ${signer.publicKey.toBase58()} is registered with a post-quantum key that ${files[1]} doesn't hold. ${id} gets a new pair; the old files are kept as *${aside}`);
        continue;
      }
      await llm.requirePq(signer, key);
      voices[id] = signer;
      break;
    }
  }
  console.error(`post-quantum keys: the story key and ${voiceIds.length} voices sign with Ed25519 and ML-DSA-44; Steps are paid by ${llm.stepPayer.publicKey.toBase58()}`);
  return { from: node.postQuantumFrom, story: node.payer.publicKey, steps: llm.stepPayer.publicKey, voices };
}

function moveToChain({ picks, profiles, reports }, nextChain) {
  if (picks) picks.reset(nextChain);
  if (profiles) profiles.reset(nextChain);
  if (reports) reports.reset(nextChain);
}

async function runChat() {
  const state = openState({ file: STATE_FILE, model: MODEL });
  const saved = state.load();
  if (saved) feed.restore(saved);
  // Stopped (a deploy): tell viewers, end the turn being written, save, and go. Registered
  // before the node starts, so it runs before chain.cjs's own handler.
  let feedServer = null;
  let story = null;
  let chain = null;
  // Set once a stop begins: from then on a turn that fails (its node is going away) waits for
  // the exit instead of restarting anything.
  let stopping = false;
  process.once("SIGTERM", async () => {
    stopping = true;
    if (story) story.leaveTurn();
    emit({ type: "pause", reason: "update" });
    if (feedServer) stopTaking(feedServer, feed.clients);
    if (story) story.save();
    if (laneAsked) laneAsked.save();
    console.error("stopping: the story is saved");
    // The node saves a snapshot of the chain as it stops: wait for it (but not forever).
    if (chain && chain.node.isRunning()) {
      chain.node.stop();
      await Promise.race([chain.node.done, sleep(25_000)]);
      console.error(chain.node.isRunning() ? "the node didn't stop in time" : "the node stopped");
    }
    setTimeout(() => process.exit(143), 300);
  });
  const info = chatInfo(MODEL);
  const enc = new Encoder(MODEL);
  chain = await bootChatChain(info);
  if (chain.node.fresh) console.error(`a new chain: ${chain.node.reason}`);
  let picks = null;
  let profiles = null;
  let reports = null;
  const genesis = () => chain.node.genesis.genesis_blockhash;
  story = await openStory({
    state,
    saved,
    feed,
    info,
    encode: (text) => enc.encode(text),
    castFile: CAST_FILE,
    seed: SEED,
    chain: () => chain,
    restart: async () => {
      chain.node.stop();
      await chain.node.done;
      chain = await bootChatChain(info);
    },
    onNewChain: (nextChain) => moveToChain({ picks, profiles, reports }, nextChain),
    Session,
    lane: LANE,
    kept: KEEP_CHAIN,
    turns: TURNS,
    seasonTurns: SEASON_TURNS,
    pauseMs: PAUSE_MS,
    sleep,
    soFar: SO_FAR,
    asks: VISITOR_ASKS ? { file: ASKS_LOG } : null,
    recordFile: STORY_LOG,
    pages: PAGES,
    stopping: () => stopping,
    debug: Boolean(process.env.STORY_DEBUG),
  });
  // Readers' picks, where they're switched on and the story has a record. The lines that can be
  // dealt are the newest of the record, on this chain; the log of signed picks says who has
  // already read which.
  if (READER_PICKS && !(story.record && PICKS_LOG)) console.error("picks aren't open: the story has no record here (TERMINAL_STATE)");
  else if (READER_PICKS) {
    try {
      picks = openPicks({
        log: new Transcript(PICKS_LOG),
        logged: (add) => fs.existsSync(PICKS_LOG) && each(PICKS_LOG, add),
        story: (add, tail) => each(STORY_LOG, (e, hash) => { if (e.chain === story.chainNo) add(e, hash); }, tail),
        cast: story.castNames(),
        chain: genesis(),
        saved: story.sameChain ? saved.picks : null,
        onTaken: (wallet, lines) => profiles && profiles.notePicks(wallet, lines),
      });
    } catch (e) {
      console.error(`picks aren't open: ${PICKS_LOG}: ${e.message}`);
    }
  }
  // Readers' profiles and characters, where they're switched on: who each wallet is, the line
  // of characters sent into the story, and the two steps the page takes.
  profiles = READER_CHARACTERS
    ? openProfiles({
        file: PROFILES_LOG,
        asked: (add) => ASKS_LOG && fs.existsSync(ASKS_LOG) && each(ASKS_LOG, add),
        picked: (add) => PICKS_LOG && fs.existsSync(PICKS_LOG) && each(PICKS_LOG, add),
        cast: story.castNames(),
        loves: Object.keys(CAST_FILE.topics),
        chain: genesis(),
        chainNo: () => story.chainNo,
        chapterAt: () => story.chapterAt,
        turnMs: () => story.turnMs,
        saved: saved && saved.guests,
        site: SITE_URL,
        fonts: process.env.NEURON_FONTS || path.join(__dirname, "weights", "fonts"),
        emit,
      })
    : null;
  // Operators, where they're switched on and the chain carries on (a chain that starts fresh
  // every so often has nothing to follow for long). Their reports go in a log like the others.
  if (OPERATORS && !(KEEP_CHAIN && OPERATORS_LOG)) console.error("operators' reports aren't taken: that needs --keep-chain, a chain that carries on");
  else if (OPERATORS) {
    try {
      reports = openReports({
        log: new Transcript(OPERATORS_LOG),
        logged: (add) => fs.existsSync(OPERATORS_LOG) && each(OPERATORS_LOG, add),
        file: OPERATORS_LOG,
        maxBytes: OPERATORS_LOG_MAX,
        oddAfter: OPERATORS_ODD_AFTER,
        chain: genesis(),
        nodeUrl: () => chain.node.url,
      });
    } catch (e) {
      console.error(`operators' reports aren't taken: ${OPERATORS_LOG}: ${e.message}`);
    }
  }
  await story.carryOn({ picks, profiles });
  const rpcInfo = () => {
    const told = story.info();
    return {
      chain: told.chain,
      // What registering this chain on Solana needs (neuron-node init-settlement).
      genesis: { blockhash: chain.node.genesis.genesis_blockhash, stateRoot: chain.node.genesis.genesis_state_root, time: chain.node.genesis.genesis_time },
      settlement: SETTLEMENT ? { chainId: SETTLEMENT.chain_id, everyBlocks: SETTLEMENT.every_blocks } : null,
      program: chain.node.program.toBase58(),
      model: chain.model.address.toBase58(),
      modelName: info.name,
      parts: chain.model.parts.map((p) => p.toBase58()),
      sha256: info.fingerprint,
      session: told.session,
      // On a chain with the model lane, where the story is a lane conversation (absent otherwise).
      lane: LANE || undefined,
      cacheParts: told.cacheParts,
      now: told.now,
      turnsOnChain: told.turnsOnChain,
      cast: told.cast,
      // Post-quantum keys, where the chain has them: the program, the block it's there from
      // (0: since genesis; replaying the chain needs this number), the story's key (the
      // session's authority) and who pays for Steps. Each voice's own key is its `signer` above.
      keys: chain.keys ? { program: pq.PROGRAM_ID.toBase58(), scheme: "ML-DSA-44", from: chain.keys.from, story: chain.keys.story.toBase58(), steps: chain.keys.steps.toBase58() } : null,
      asks: told.asks,
      record: told.record,
      pages: told.pages,
      // Readers' picks at /feed/picks: how many lines a sheet holds, the counts so far, and the
      // log's length and the hash of its last entry.
      picks: picks ? { ...picks.info(), record: picks.record() } : null,
      // Readers' profiles and characters: how many profiles there are, how many characters wait
      // for their visit and how many were sent in since the start, and the profiles' log (its
      // length and the hash of its last entry).
      // `pictures`: whether a shared visit gets a picture of its own here.
      guests: profiles ? profiles.status() : null,
      // Operators at /feed/operators: how many copies of this chain have reported, how many
      // are running, the reports taken, and the log's length and the hash of its last entry.
      operators: reports ? reports.info() : null,
      turns: told.turns,
    };
  };
  // Readers' own terminals, where they're switched on: their sessions are on this chain, at a
  // shorter context than the story's (apps/terminal/chat LIMITS.maxSeq), and follow it when it restarts.
  let chats = null;
  let modelsApi = null;
  let lendingApi = null;
  let gate = null;
  let privateDesk = null;
  let privateLink = null;
  if (READER_TERMINAL) {
    const list = readerModels({ file: process.env.TERMINAL_CHAT_MODELS, model: MODEL, name: info.name });
    const readers = await openRooms({
      list,
      chain: () => chain,
      llm: () => chain.chatsLlm,
      Session,
      modelAt: ChatModel.at,
      chatInfo,
      chatInfoLater,
      encoderOf: (model) => new Encoder(model),
      encoders: new Map([[MODEL, enc]]),
      sessionsFile: READER_SESSIONS,
      nodeCopy: (address) => path.join(path.resolve(ROLLUP, process.env.TERMINAL_WORK || "target/terminal"), "data", "models", `${address}.nllm`),
      liveAddresses: LANE ? async () => new Set((await laneModelsAt(chain.node.url)).map((m) => m.model)) : null,
      log: (m) => console.error(m),
    });
    const { addressOf } = readers;
    // Who holds NEURON, asked of Solana when a wallet signs in and again while its pass is in
    // use; only where the list keeps a model for holders.
    gate = await openGate({
      env: process.env,
      accessFile: GATE_ACCESS_FILE,
      mint: HOLDERS_MINT,
      priceUrl: HOLDERS_PRICE_URL,
      priceHost: hostOf(HOLDERS_PRICE_URL),
      stateDir: STATE_FILE ? path.dirname(STATE_FILE) : null,
      chain: genesis,
      models: list,
      log: (m) => console.error(m),
    });
    const { access, gated, holders: passes } = gate;
    if (LANE_GATE_KEY) {
      if (!passes) throw new Error("The gate key (LANE_GATE_KEY_FILE or LANE_GATE_KEY) needs the wallet gate: set GATE_PROVIDERS, or HOLDERS_RPC_URL, and a model or tool kept for holders");
      lendingApi = new Lending({ dataDir: laneDataDir(), first: LANE_OPERATORS, chances: LANE_CHANCES, holders: passes, access, chain: genesis, key: LANE_GATE_KEY, log: (m) => console.error(m) });
      const tell = () => lendingApi.push(chain.node.url).catch((e) => console.error(`lending: ${e.message}`));
      setInterval(tell, LANE_GATE_EVERY_MS).unref();
      tell();
      console.error(`lending: ${LANE_GATE_KEY.publicKey.toBase58()} tells the node every ${LANE_GATE_EVERY_MS / 1000} seconds which linked wallets pass the gate`);
    }
    const offered = LANE ? list : list.filter((e) => !e.address);
    modelsApi = openModelList({ offered, addressOf: (e) => addressOf(e).toBase58(), nodeUrl: () => chain.node.url, lane: LANE, filesDir: path.join(laneDataDir(), "models") });
    chats = await readers.start({ passes, gated });
    if (PRIVATE_CHATS) {
      const approved = approvedMachines(PRIVATE_MACHINES);
      privateLink = new WorkLink({ genesis, standing: (key) => readStanding(laneDataDir())[key] ?? null, chances: LANE_CHANCES });
      privateDesk = new PrivateDesk({ models: chats, approved, link: privateLink, receipts: new Receipts(PRIVATE_RECEIPTS), log: (m) => console.error(m) });
      console.error(`private chats: ${approved().size} approved machines in ${PRIVATE_MACHINES}, receipts kept in ${PRIVATE_RECEIPTS}`);
    }
  }
  const status = () => {
    const told = story.info();
    return { status: "ok", run: feed.run, turn: told.turn, chain: told.chain, turnsOnChain: told.turnsOnChain, kept: KEEP_CHAIN, clients: feed.clients.size, asksWaiting: told.asks ? told.asks.waiting : null, guestsWaiting: profiles ? profiles.guests.waiting() : null, readerTerminal: chats ? chats.info() : null, holders: gate ? gate.status() : null, uptimeSeconds: Math.round((Date.now() - feed.started) / 1000) };
  };

  const hello = () => story.hello();
  if (RECORD) emit(hello());
  else feedServer = serveFeed(hello, status, { url: () => chain.node.url, node: () => chain.node, info: rpcInfo }, { asks: story.asks, picks, profiles, chats, reports, models: modelsApi, lending: lendingApi, privateDesk, privateLink });
  console.error(`${info.name} (${info.fingerprint.slice(0, 16)}…) at genesis on ${chain.node.url}; feed ${RECORD ? "recording to " + RECORD : `http://${FEED_HOST}:${FEED_PORT}/feed`}` + (PAUSE_MS ? `; ${PAUSE_MS} ms between turns` : "") + (KEEP_CHAIN ? `; one chain, kept in ${process.env.TERMINAL_WORK || "target/terminal"}` + (SETTLEMENT ? `, checkpointed to Solana every ${SETTLEMENT.every_blocks} blocks` : "") : Number.isFinite(SEASON_TURNS) ? `; fresh chain every ${SEASON_TURNS} turns` : ""));

  await story.run();
  if (RECORD) {
    const out = path.resolve(REPO, RECORD);
    fs.writeFileSync(out, JSON.stringify({ recorded: new Date().toISOString(), events: feed.recorded }));
    console.error(`recorded ${feed.recorded.length} events to ${out}`);
  }
  enc.close();
  chain.node.stop();
  process.exit(0);
}

if (require.main === module) {
  (CHAT ? runChat : main)().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { serveFeed, moveToChain };
