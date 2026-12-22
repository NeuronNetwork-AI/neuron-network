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
// keep bringing up become their likes (llm/characters.cjs, cast and topics in llm/cast.json).
//
// The feed is Server-Sent Events on http://127.0.0.1:4174/feed (CORS for the local site).
// Beside it, /rpc is a read-only window onto the chain the characters write on, so the
// explorer can show their transactions (lookups only: no sending, no faucet; size- and
// rate-limited), and /rpc/info names the program, the model and each character's session. What
// the explorer's first page asks for is read ahead and answered from memory (llm/reads.cjs).
//
// Always-on (deploy/terminal): `--host ::` serves the feed on the private network (the site
// proxies it at neuronnetwork.dev/feed), `--pause-ms` paces turns for reading, and
// `--keep-chain` keeps one chain going in TERMINAL_WORK (a volume) across restarts and deploys:
// the node saves snapshots and archives old blocks, so memory and disk stay bounded (see
// KEEP_CHAIN). Without it, `--season-turns N` starts a fresh chain every N turns instead. Events
// carry ids, so a viewer who reconnects resumes where they left off. A failed turn restarts the
// node (or, without --keep-chain, starts a fresh chain) instead of the process. With a chat
// model and TERMINAL_STATE set (a file on a volume), the story survives restarts too: see
// loadState. Beside that file the terminal keeps the whole story, line by line, for anyone to
// read at /feed/story (see STORY_LOG), and readers can be dealt ten of its lines and sign their
// picks on them (see READER_PICKS). Other people's copies of the chain can follow it from here
// and report what they find (see OPERATORS).

const fs = require("fs");
const http = require("http");
const path = require("path");
const { Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { laneSlot, loadInfo, Tokenizer, startLocalNode, Llm, stream, MODELS, ROLLUP, REPO } = require("./chain.cjs");
const { loadCast, updateLikes, storyPersona, storyIntro, chapterOpening, chatSystem, chapterAsk, turnAsk, readerAsk, guestArrives, guestSays, guestAnswered, guestTalks, chatLine, isEcho } = require("./characters.cjs");
const { chatInfo, chatInfoLater, Encoder, ChatModel, StorySession, DONE } = require("./story.cjs");
const pq = require("./pq.cjs");
const { Asks, AskError, TEXT_MAX, blocked } = require("./asks.cjs");
const { Transcript, each } = require("./transcript.cjs");
const { Picks, PickError } = require("./picks.cjs");
const { Guests, sameSheet } = require("./guests.cjs");
const { Profiles, ProfileError } = require("./profiles.cjs");
const { Cards, momentOf, postFor, sharePage } = require("./card.cjs");
const { Chats, ChatRooms, ChatError, chainBackend, LIMITS: CHAT_LIMITS } = require("./chats.cjs");
const { HolderError, NEURON_MINT, tokenPrice } = require("./holders.cjs");
const { gatePlan, holdersFor, Access } = require("./gate.cjs");
const { BalanceFeed, wsProvider } = require("./watch.cjs");
const { Pages, loadKey, hostOf, PROGRAM_ID: PAGES_PROGRAM_ID } = require("./pages.cjs");
const { Operators, OperatorError } = require("./operators.cjs");
const { listModels } = require("./modellist.cjs");
const { writers, joinStatus } = require("./writers.cjs");
const { withReconnecting, LastAsked } = require("./reconnecting.cjs");
const { Reads } = require("./reads.cjs");
const { LaneSession } = require("../lane-client/lane.cjs");
const { readRules, sendNotice, fundAuthority, passUpload, NOTICE_METHODS, UPLOAD } = require("./models.cjs");
const { operatorKeys, passWork, joinLimit, WORK } = require("./work.cjs");
const { Lending, lendingRoute, gateKey, joining } = require("./lending.cjs");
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
const CAST_FILE = loadCast();
const CAST = CAST_FILE.characters;
const NARRATOR = CAST_FILE.narrator;

// `run` names this process's story: a reconnecting viewer with the same run resumes it.
const feed = { clients: new Set(), backlog: [], started: Date.now(), seq: 0, run: Date.now().toString(36) };
const recorded = [];

// ---- carrying the story across restarts -----------------------------------------------------
// With TERMINAL_STATE naming a file (on a volume, in deploy/terminal), the chat terminal saves
// where the story is after every turn and when it's stopped: the run, the feed's recent events,
// the turn number, the chapter, and everyone's likes and lines. The next process picks it up,
// so open pages carry on as after a dropped connection. Its chain is new (the old one went with
// the process), so it starts a new chapter, and links to the old chain's transactions stop
// working.
const STATE_FILE = process.env.TERMINAL_STATE || null;
const STATE_VERSION = 1;

// Questions from readers (VISITOR_ASKS=1 on the server, chat models only): a reader's wallet
// signs a short question for one of the cast, and that character answers it on its next turn
// (asks.cjs). Every signed question, and what became of it, is added to a log beside the saved
// story: a line there proves by itself that the wallet asked.
const VISITOR_ASKS = arg("asks", null) !== null || process.env.VISITOR_ASKS === "1";
const ASKS_LOG = process.env.TERMINAL_ASKS || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "asks.jsonl") : null);
function logAsk(entry) {
  if (!ASKS_LOG) return;
  try {
    fs.mkdirSync(path.dirname(ASKS_LOG), { recursive: true });
    fs.appendFileSync(ASKS_LOG, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
  } catch (e) {
    console.error(`couldn't add to ${ASKS_LOG}: ${e.message}`);
  }
}

// The story, kept (transcript.cjs): every line and passed turn of a chat model's story, with
// its question, its transaction and its blocks, in a file beside the saved story that only ever
// grows. Anyone can read it (GET /feed/story) and keep a checked copy (llm/story-backup.cjs).
const STORY_LOG = process.env.TERMINAL_STORY || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "story.jsonl") : null);

// Readers' picks (READER_PICKS=1 on the server, chat models only, and only where the story has
// a record): a reader's wallet is dealt ten lines of the record and signs a pick on each one,
// "good", "not good" or "not sure" (picks.cjs). Every signed sheet is added to a log beside the
// record and kept the same way, each entry naming the hash of the one before. Anyone can read it
// (GET /feed/picks) and keep a checked copy (llm/picks-backup.cjs).
const READER_PICKS = arg("picks", null) !== null || process.env.READER_PICKS === "1";
const PICKS_LOG = process.env.TERMINAL_PICKS || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "picks.jsonl") : null);

// Readers' profiles and characters (READER_CHARACTERS=1 on the server, chat models only): a
// reader who connects a wallet has a profile (profiles.cjs) with one character of their own, a
// name they type and three picks from short lists (guests.cjs). The wallet signs the profile,
// and the same signature can send the character into the story. Characters that were sent wait
// in a line, and each gets a visit of two or three turns: the narrator brings it in, it says a
// line, and one of the friends welcomes it. Every signed profile and every visit is added to a
// log beside the saved story, kept like the story's record (each entry names the hash of the
// one before). Anyone can read it (GET /feed/profiles). Without a place for it the profiles
// last only until the terminal stops.
const READER_CHARACTERS = arg("characters", null) !== null || process.env.READER_CHARACTERS === "1";
// Readers' own terminals (READER_TERMINAL=1 on the server, chat models only; the page is
// site/terminal/): each reader talks to the model in a conversation of their own, on this chain,
// beside the story. A few sessions are kept for them and reused (chats.cjs); their addresses
// are kept beside the saved story, so a restart uses the same accounts. The conversations
// themselves last only until the terminal stops.
const READER_TERMINAL = arg("reader-terminal", null) !== null || process.env.READER_TERMINAL === "1";
const READER_SESSIONS = process.env.TERMINAL_READER_SESSIONS || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "reader-sessions.json") : null);
// A model on the readers' list (TERMINAL_CHAT_MODELS) can be kept for wallets that hold NEURON
// ("holders": true; holders.cjs). A reader signs in with a wallet (POST /feed/holder) and the
// terminal asks Solana, through the gate's providers, what the wallet holds of HOLDERS_MINT
// (NEURON unless set, for trying this out with another token).
const HOLDERS_MINT = process.env.HOLDERS_MINT || NEURON_MINT;
// A model or tool kept for NEURON holders is gated by one rule (gate.cjs): the amounts, the test
// day and two Solana providers that tell balances as they change come from GATE_* settings, and
// GATE_ACCESS_FILE says which models and tools are free and which are gated, read again when it
// changes (the file shipped in the image unless set). Without two providers the service says so and keeps
// gated models and tools closed, and serves the free ones; GATE_PROVIDERS names the two.
const GATE_ACCESS_DEFAULT = path.join(__dirname, "..", "deploy", "terminal", "gate-access.json");
const GATE_ACCESS_FILE = process.env.GATE_ACCESS_FILE || (fs.existsSync(GATE_ACCESS_DEFAULT) ? GATE_ACCESS_DEFAULT : null);
// NEURON's price, from Jupiter's price API, is read once every GATE_PRICE_MINUTES for everyone.
const HOLDERS_PRICE_URL = process.env.HOLDERS_PRICE_URL || "https://lite-api.jup.ag/price/v3";
const isAddress = (a) => {
  try {
    return typeof a === "string" && new PublicKey(a).toBase58() === a;
  } catch (_) {
    return false;
  }
};
const PROFILES_LOG = process.env.TERMINAL_PROFILES || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "profiles.jsonl") : null);
// Where the site is, for the link a reader shares about their character's visit: the page it
// opens (GET /feed/share/<wallet>/<n>) names its picture (GET /feed/card/<wallet>/<n>.png, see
// card.cjs) by its whole address, and sends a person on to the reader's profile on the site.
const SITE_URL = (process.env.SITE_URL || "https://neuronnetwork.dev").replace(/\/+$/, "");

// The story on Solana (STORY_PAGES=1 on the server, and only where the story has a record):
// about once an hour the driver posts the record's new entries to Solana as a page, the lines
// themselves and the record's fingerprint, through the neuron_record program (pages.cjs). It
// needs a Solana address to send to (PAGES_RPC_URL) and the recorder's key (PAGES_KEY, the key
// itself, or PAGES_KEYPAIR, a file). Each posted page is noted in a log beside the saved story
// (GET /feed/pages). A page that can't be sent is tried again later; the story never waits.
const STORY_PAGES = arg("pages", null) !== null || process.env.STORY_PAGES === "1";
const PAGES_LOG = process.env.TERMINAL_PAGES || (STATE_FILE ? path.join(path.dirname(STATE_FILE), "pages.jsonl") : null);

/** Starts posting the record at STORY_LOG to Solana. Throws if something it needs is missing. */
function startPages() {
  const url = process.env.PAGES_RPC_URL;
  const key = process.env.PAGES_KEY || process.env.PAGES_KEYPAIR;
  if (!url || !key) throw new Error("PAGES_RPC_URL and the recorder's key (PAGES_KEY or PAGES_KEYPAIR) have to be set");
  const { Connection } = require("@solana/web3.js");
  const pages = new Pages({
    file: STORY_LOG,
    connection: new Connection(url, "confirmed"),
    recorder: loadKey(key),
    id: Number(process.env.PAGES_ID || 1),
    programId: new PublicKey(process.env.PAGES_PROGRAM || PAGES_PROGRAM_ID.toBase58()),
    log: PAGES_LOG,
    priority: Number(process.env.PAGES_PRIORITY || 0),
  });
  console.error(`the story's pages go to record ${pages.record.toBase58()} on ${hostOf(url)}, signed by ${pages.recorder.publicKey.toBase58()}`);
  return pages.start();
}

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

function loadState() {
  if (!STATE_FILE) return null;
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return s.version === STATE_VERSION && s.model === MODEL ? s : null;
  } catch (_) {
    return null;
  }
}

function saveState(state) {
  if (!STATE_FILE || !state) return;
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(state));
    fs.renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
  } catch (e) {
    console.error(`couldn't save the story to ${STATE_FILE}: ${e.message}`);
  }
}

// Live-only: how a line's work is going, about once a second. Viewers who connect later don't
// need it, and kept in the backlog it would crowd out real lines; it has no id, so a reconnect
// resumes from the last real event.
function emitLive(ev) {
  ev.t = Date.now() - feed.started;
  if (RECORD) recorded.push(ev);
  const line = `data: ${JSON.stringify(ev)}\n\n`;
  for (const res of feed.clients) res.write(line);
}

function emit(ev) {
  ev.t = Date.now() - feed.started;
  ev.seq = ++feed.seq;
  feed.backlog.push(ev);
  if (feed.backlog.length > 600) feed.backlog.splice(0, feed.backlog.length - 600);
  if (RECORD) recorded.push(ev);
  const line = `id: ${ev.seq}\ndata: ${JSON.stringify(ev)}\n\n`;
  for (const res of feed.clients) res.write(line);
}

// ---- read-only RPC ---------------------------------------------------------------------
// The public explorer reads the characters' chain through this. Only lookups pass; anything
// that would write (sendTransaction, requestAirdrop) or scan the whole chain
// (getProgramAccounts) is refused with "method not found", which the explorer handles. On a chain
// with the model lane one kind of transaction is sent on: the notice, signed by the key that adds
// models, that a model is coming (models.cjs).
const READ_METHODS = new Set([
  "getAccountInfo", "getBalance", "getBlock", "getBlockHeight", "getBlockTime", "getBlocks",
  "getBlocksWithLimit", "getEpochInfo", "getFirstAvailableBlock", "getGenesisHash", "getHealth",
  "getMultipleAccounts", "getSignatureStatuses", "getSignaturesForAddress", "getSlot",
  "getTransaction", "getTransactionCount", "getVersion",
  // The model lane's conversations, decoded (a chain without the lane answers with an error), and
  // its models, which `neuron-node write` asks for before it gets them.
  "getConversation", "getLaneModels",
  // What `neuron-node check-answer` reads to check one answer (docs/checking-answers.md).
  "getAnswerProof", "getBlockHeaders",
]);
const RPC_MAX_BODY = 64 * 1024;
const RPC_MAX_BATCH = 25;
// Calls per 10 s, counted per batch item, and a fifth of one when the window already holds the
// answer (reads.cjs): per viewer (X-Real-IP from Railway's edge, which the site's Caddy passes
// through; else the first X-Forwarded-For address; else the socket) and for everyone together,
// so no single viewer can load the node. A spoofed address only splits one viewer's allowance;
// the total still holds.
const RPC_PER_CLIENT = 300;
const RPC_TOTAL = 3000;
const rpcUse = { window: 0, total: 0, byClient: new Map() };
function rpcAllowed(client, calls) {
  const now = Math.floor(Date.now() / 10_000);
  if (now !== rpcUse.window) Object.assign(rpcUse, { window: now, total: 0, byClient: new Map() });
  const mine = (rpcUse.byClient.get(client) || 0) + calls;
  if (mine > RPC_PER_CLIENT || rpcUse.total + calls > RPC_TOTAL) return false;
  rpcUse.byClient.set(client, mine);
  rpcUse.total += calls;
  return true;
}
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function proxyRpc(req, res, reads, connection) {
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > RPC_MAX_BODY) return send(413, rpcError(null, -32600, "Request too large"));
    chunks.push(c);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(400, rpcError(null, -32700, "Parse error")); }
  const batch = Array.isArray(body);
  const calls = batch ? body : [body];
  if (!calls.length || calls.length > RPC_MAX_BATCH) return send(400, rpcError(null, -32600, `Send 1 to ${RPC_MAX_BATCH} calls at a time`));
  const source = req.headers["x-real-ip"] ? "x-real-ip" : req.headers["x-forwarded-for"] ? "x-forwarded-for" : "socket";
  const client = String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "?";
  // Said once per run, so the deploy log shows whether viewers get an allowance each.
  if (!proxyRpc.told) {
    proxyRpc.told = true;
    console.error(`rpc: viewers told apart by ${source}`);
  }
  const allowed = (c) => Boolean(c) && typeof c === "object" && (READ_METHODS.has(c.method) || (LANE && NOTICE_METHODS.has(c.method)));
  // A signature is checked for it, so it uses more of the allowance and comes by itself.
  if (LANE && !batch && body && body.method === "sendTransaction") {
    if (!rpcAllowed(client, 10)) return send(429, rpcError(body.id, 429, "Too many requests; try again in a few seconds"));
    const answer = await sendNotice(connection(), body.params).catch(() => ({ error: { code: -32000, message: "The chain isn't answering right now" } }));
    return send(200, { jsonrpc: "2.0", id: body.id ?? null, ...answer });
  }
  const pass = calls.filter(allowed).map((c) => [c.method, c.params]);
  // What the window already holds costs the chain nothing, so it uses less of the allowance.
  if (!rpcAllowed(client, calls.length - pass.length + reads.cost(pass))) return send(429, rpcError(null, 429, "Too many requests; try again in a few seconds"));
  let answers = [];
  if (pass.length) {
    try {
      answers = await reads.answer(pass);
    } catch {
      return send(502, rpcError(null, -32000, "The chain isn't answering right now"));
    }
  }
  // A result is kept as the JSON it is sent as (reads.cjs), so it goes out as it is.
  let next = 0;
  const out = calls.map((c) => {
    if (!allowed(c)) return JSON.stringify(rpcError(c && c.id, -32601, "Method not found: this endpoint is read-only"));
    const a = answers[next++];
    const id = JSON.stringify(c.id ?? null);
    return a.error ? `{"jsonrpc":"2.0","id":${id},"error":${JSON.stringify(a.error)}}` : `{"jsonrpc":"2.0","id":${id},"result":${a.json}}`;
  });
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(batch ? `[${out.join(",")}]` : out[0]);
}
/** The chain's answers for the window, remembered (reads.cjs) and, for the explorer's overview,
 *  read ahead of time. */
function readsOf(rpc) {
  const ask = async (calls) => {
    const r = await fetch(rpc.url(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calls), signal: AbortSignal.timeout(10_000) });
    const got = await r.json();
    const byId = new Map((Array.isArray(got) ? got : [got]).map((a) => [a.id, a]));
    return calls.map((c) => byId.get(c.id));
  };
  return new Reads({ ask, node: rpc.node, info: rpc.info }).start();
}

// What a page posts for a reader (a question, picks): a small JSON object. Gives back
// { body }, or { status } when it's too long (413) or isn't one (400).
const POST_MAX_BODY = 4096;
async function postedObject(req, max = POST_MAX_BODY) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > max) return { status: 413 };
    chunks.push(c);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { body = null; }
  return body && typeof body === "object" && !Array.isArray(body) ? { body } : { status: 400 };
}
const sendJson = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};
const clientOf = (req) => String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "?";

// A reader's question, in two steps (see asks.cjs): { wallet, to, text } gets back the message
// to sign ({ sign }); { message, signature } puts the question in line. Limits are per wallet and per
// viewer (told apart the way /rpc tells them apart).
async function takeAsk(req, res, ask) {
  if (!ask) return sendJson(res, 404, { error: "closed", message: "Questions aren't open right now." });
  const { body, status } = await postedObject(req);
  if (status === 413) return sendJson(res, 413, { error: "size", message: "That's too long to be a question." });
  if (!body) return sendJson(res, 400, { error: "body", message: "That isn't a question this page made. Send it again." });
  const client = clientOf(req);
  try {
    sendJson(res, 200, body.signature !== undefined ? ask.submit(body, client) : ask.prepare(body, client));
  } catch (e) {
    if (!(e instanceof AskError)) throw e;
    sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
  }
}

// A reader's picks, in three steps (see picks.cjs): { wallet } gets back ten lines to read;
// { wallet, sheet, picks } the message to sign ({ sign }); { message, signature } sends the
// signed picks. Limits are per wallet and per viewer, as for questions; and since a signature
// is checked for anything that looks like picks, every post also counts against the viewer's
// and everyone's allowance of calls (rpcAllowed), five calls each.
async function takePick(req, res, pick) {
  if (!pick) return sendJson(res, 404, { error: "closed", message: "Picks aren't open right now." });
  if (!rpcAllowed(clientOf(req), 5)) return sendJson(res, 429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." });
  const { body, status } = await postedObject(req);
  if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: "That isn't a set of picks this page made. Send it again." });
  try {
    sendJson(res, 200, body.signature !== undefined ? pick.submit(body) : body.picks !== undefined ? pick.prepare(body) : pick.deal(body, clientOf(req)));
  } catch (e) {
    if (!(e instanceof PickError)) throw e;
    sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
  }
}

// A reader's profile, in two steps (see profiles.cjs): { wallet, name, character, visit } gets
// back the message to sign ({ sign }); { message, signature } saves the profile and, if it says
// so, sends the character into the story. Limits are per wallet and per viewer; and since a
// signature is checked for anything that looks like a profile, every post also counts as two
// calls against the viewer's and everyone's allowance (rpcAllowed).
async function takeProfile(req, res, profile) {
  if (!profile) return sendJson(res, 404, { error: "closed", message: "The story isn't taking characters right now." });
  if (!rpcAllowed(clientOf(req), 2)) return sendJson(res, 429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." });
  const { body, status } = await postedObject(req);
  if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: "That isn't a profile this page made. Send it again." });
  try {
    sendJson(res, 200, body.signature !== undefined ? profile.submit(body, clientOf(req)) : profile.prepare(body, clientOf(req)));
  } catch (e) {
    if (!(e instanceof ProfileError)) throw e;
    sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
  }
}

// An operator's signed report (see operators.cjs): { message, signature }. A signature is checked
// and the chain is asked for a block for each one, so every post counts against the sender's
// and everyone's allowance of calls, five calls each.
async function takeReport(req, res, follow) {
  if (!follow) return sendJson(res, 404, { error: "closed", message: "Nobody collects operators' reports here." });
  if (!rpcAllowed(clientOf(req), 5)) return sendJson(res, 429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." });
  const { body, status } = await postedObject(req, 8192);
  if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: "That isn't an operator's report." });
  try {
    sendJson(res, 200, await follow.take(body, clientOf(req)));
  } catch (e) {
    if (!(e instanceof OperatorError)) throw e;
    sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
  }
}

// What an operator downloads: /sync and the routes under it are passed on to the node as they
// are asked (rollup/node/src/sync.rs has what each one gives), and nothing else is: the chain's
// files, a model's card check answers (/sync/check/<model>), snapshots and blocks. A request
// for blocks counts as one call against the same allowance as /rpc. The big ones (a model, a
// snapshot) count as twenty, and only SYNC_BIG_AT_ONCE of them run at a time.
const SYNC_PATH = /^\/sync(?:\/genesis\.json|\/file\/(?:programs|models)\/[A-Za-z0-9._-]{1,128}|\/check\/[1-9A-HJ-NP-Za-km-z]{32,44}|\/snapshot\/\d{1,20}|\/blocks)?$/;
const SYNC_BIG = /^\/sync\/(?:file|snapshot)\//;
const SYNC_BIG_AT_ONCE = 4;
let syncBig = 0;
function proxySync(req, res, nodeUrl) {
  const [url, query = ""] = (req.url || "").split("?");
  if (!SYNC_PATH.test(url)) return sendJson(res, 404, { error: "none", message: "There is nothing here to follow." });
  const big = SYNC_BIG.test(url);
  if (!rpcAllowed(clientOf(req), big ? 20 : 1)) return sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
  if (big && syncBig >= SYNC_BIG_AT_ONCE) return sendJson(res, 429, { error: "busy", message: "Others are downloading right now; try again in a minute" });
  // Only the three numbers a request for blocks takes are passed on.
  const asked = new URLSearchParams(query);
  const passed = new URLSearchParams();
  if (url === "/sync/blocks") for (const k of ["after", "limit", "wait"]) if (/^\d{1,20}$/.test(asked.get(k) || "")) passed.set(k, asked.get(k));
  const target = new URL(url + (passed.size ? `?${passed}` : ""), nodeUrl());
  if (big) syncBig += 1;
  let open = true;
  const done = () => {
    if (open && big) syncBig -= 1;
    open = false;
  };
  const up = http.request(target, { method: "GET", headers: { "Accept-Encoding": req.headers["accept-encoding"] || "identity" } }, (r) => {
    const headers = { "Cache-Control": "no-store" };
    for (const h of ["content-type", "content-length", "content-encoding", "x-neuron-tip"]) if (r.headers[h]) headers[h] = r.headers[h];
    res.writeHead(r.statusCode, headers);
    r.pipe(res);
  });
  up.on("error", () => {
    if (!res.headersSent) sendJson(res, 502, { error: "down", message: "The chain isn't answering right now" });
    else res.destroy();
  });
  res.on("close", () => {
    up.destroy();
    done();
  });
  up.end();
}

// The terminal's logs, for anyone to read and check: readers' questions (GET /feed/ask), the
// story (GET /feed/story), readers' picks (GET /feed/picks), readers' profiles (GET
// /feed/profiles) and operators' reports (GET /feed/operators). `?from=<byte>` gives whole
// lines from that offset, up to LOG_CHUNK, with where the next read starts and the log's size in
// headers (X-Asks-Next and X-Asks-Size, or X-Story-…, X-Picks-…, X-Profiles-…, X-Operators-…).
// A log only ever grows, so
// a copy is kept up to date by asking for what comes after the copy's own size
// (llm/asks-backup.cjs, llm/story-backup.cjs, llm/picks-backup.cjs). Each "asked" line of the
// questions and each sheet of picks carries the message and the wallet's signature of it; each
// entry of the story and of the picks names the hash of the entry before it.
const LOG_CHUNK = 256 * 1024;
function serveLog(req, res, file, name, none) {
  const fail = (status, error, message) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error, message }));
  };
  if (!file || !fs.existsSync(file)) return fail(404, "none", none);
  if (!rpcAllowed(clientOf(req), 10)) return fail(429, "rate", "Too many requests; try again in a few seconds");
  const size = fs.statSync(file).size;
  const from = Number(new URLSearchParams((req.url || "").split("?")[1] || "").get("from") || 0);
  if (!Number.isInteger(from) || from < 0 || from > size) return fail(416, "range", `The log is ${size} bytes long.`);
  const buf = Buffer.alloc(Math.min(LOG_CHUNK, size - from));
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, buf, 0, buf.length, from);
  } finally {
    fs.closeSync(fd);
  }
  // Whole lines only (a line is a few KB at most, so a chunk always holds one).
  const end = buf.lastIndexOf(10) + 1;
  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", [`X-${name}-Next`]: String(from + end), [`X-${name}-Size`]: String(size), "Access-Control-Expose-Headers": `X-${name}-Next, X-${name}-Size` });
  res.end(buf.subarray(0, end));
}

// A reader's character's visit, shared (see card.cjs). /feed/share/<wallet>/<n> is the link:
// a page whose head a link preview reads, and which sends a person on to the profile; without
// <n> it is the wallet's latest visit. /feed/card/<wallet>/<n>.png is the picture of that visit.
const SHARED = /^\/feed\/share\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/(\d{1,12}))?$/;
const CARD = /^\/feed\/card\/([1-9A-HJ-NP-Za-km-z]{32,44})\/(\d{1,12})\.png$/;
function serveShared(req, res, share, [, wallet, n]) {
  // With characters switched off there is no profile to send anyone to: the story itself.
  if (!share) return res.writeHead(302, { Location: `${SITE_URL}/story/`, "Cache-Control": "no-store" }).end();
  if (!rpcAllowed(clientOf(req), 1)) return sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" });
  res.end(share.page(wallet, n === undefined ? null : Number(n)));
}
async function serveCard(req, res, share, [, wallet, n]) {
  if (!share) return res.writeHead(404).end();
  if (!rpcAllowed(clientOf(req), 2)) return sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
  const png = await share.card(wallet, Number(n));
  if (!png) return res.writeHead(404, { "Cache-Control": "no-store" }).end();
  // A visit that is over doesn't change, so neither does its picture.
  res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length, "Cache-Control": "public, max-age=86400" });
  res.end(png);
}

// A reader's own terminal (chats.cjs). GET /feed/chat says whether it's open and how busy it
// is; POST /feed/chat ({ text, chat?, model?, pass? }) sends a message, in a new conversation when `chat` is
// left out (with the model `model` names, one of the ids GET /feed/chat lists), and answers { chat, turn, ahead }.
// A model kept for holders also needs `pass` with every message (takeHolder, below).
// GET /feed/chat/events?chat=<id> streams that
// conversation (Server-Sent Events): a hello with everything so far, then each thing as it
// happens. Limits are per conversation and per reader (told apart the way /rpc tells them
// apart).
const CHAT_CLOSED = { error: "closed", message: "The terminal isn't open right now." };
async function takeChat(req, res, chats) {
  if (!chats) return sendJson(res, 404, CHAT_CLOSED);
  if (!rpcAllowed(clientOf(req), 2)) return sendJson(res, 429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 });
  const { body, status } = await postedObject(req);
  if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: status === 413 ? "That message is too long to send." : "That isn't a message this page made. Send it again." });
  try {
    const str = (v) => (typeof v === "string" ? v : null);
    sendJson(res, 200, await chats.send(body.chat ?? null, body.text, clientOf(req), str(body.model), str(body.pass)));
  } catch (e) {
    if (!(e instanceof ChatError) && !(e instanceof HolderError)) throw e;
    sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
  }
}
// Signing in as a NEURON holder, for a model kept for holders, in two steps (see holders.cjs):
// { wallet } gets back the message to sign ({ sign }); { message, signature } gets a holder a
// pass ({ pass, wallet, until }), which the page sends with its messages to that model. A
// signature is checked and Solana is asked for anything that looks like a sign-in, so every post
// also counts against the viewer's and everyone's allowance of calls (rpcAllowed), five each.
// A wallet that holds none is an ordinary answer ({ none: true, message }), not a refusal: many
// wallets that try will hold none, and a browser writes a 403 into its console as an error.
const HOLDERS_CLOSED = { error: "closed", message: "No model here is kept for holders right now." };
async function takeHolder(req, res, passes) {
  if (!passes) return sendJson(res, 404, HOLDERS_CLOSED);
  if (!rpcAllowed(clientOf(req), 5)) return sendJson(res, 429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 });
  const { body, status } = await postedObject(req);
  if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: "That isn't a sign-in this page made. Try again." });
  try {
    sendJson(res, 200, body.signature !== undefined ? await passes.signIn(body, clientOf(req)) : { sign: passes.prepare(body) });
  } catch (e) {
    if (!(e instanceof HolderError)) throw e;
    if (e.code === "none") return sendJson(res, 200, { none: true, message: e.message, retryIn: e.retryIn });
    sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
  }
}
function serveChatEvents(req, res, chats) {
  if (!chats) return sendJson(res, 404, CHAT_CLOSED);
  if (!rpcAllowed(clientOf(req), 2)) return sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
  const id = new URLSearchParams((req.url || "").split("?")[1] || "").get("chat") || "";
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write("retry: 3000\n\n");
  const send = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
  const stop = chats.watch(id, (ev) => {
    send(ev);
    if (ev.type === "closed") res.end();
  });
  // No such conversation (it ended, or the terminal restarted): the page starts a new one.
  if (!stop) {
    send({ type: "gone", message: "That conversation has ended." });
    return res.end();
  }
  const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
  req.on("close", () => {
    stop();
    clearInterval(ping);
  });
}

/** The models readers may choose (TERMINAL_CHAT_MODELS: a file holding a list of { id, model,
 *  name, line, address?, system?, holders? }); with none, the chain's first model alone.
 *  `holders: true` keeps a model for wallets that hold NEURON (holders.cjs). */
function readerModels(model, name) {
  const file = process.env.TERMINAL_CHAT_MODELS;
  if (!file) return [{ id: model, model, name, line: "", address: null }];
  const list = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(list) || !list.length) throw new Error(`${file} must list at least one model`);
  for (const e of list) {
    if (!e || ![e.id, e.model, e.name, e.line].every((v) => typeof v === "string" && v)) throw new Error(`${file}: every model needs an id, a model, a name and a line`);
    if (e.holders !== undefined && typeof e.holders !== "boolean") throw new Error(`${file}: "holders" is true or false (${e.id})`);
  }
  if (new Set(list.map((e) => e.id)).size !== list.length) throw new Error(`${file}: two models have the same id`);
  return list.map((e) => ({ address: null, ...e }));
}

/** Where the sessions of the model at `index` of the list are kept: the first in `file`, the others beside it. */
function readerSessionsFile(file, id, index) {
  if (!file || index === 0) return file;
  return file.replace(/(\.json)?$/, `-${id}$1`);
}

/** The live models of the chain at `url`, as getLaneModels gives them (its `value` also holds
 *  the lane's first block, the models announced and not live yet, and the key that adds them). */
async function laneModelsAt(url) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLaneModels", params: [] }), signal: AbortSignal.timeout(5000) });
  const { result, error } = await r.json();
  if (error) throw new Error(error.message);
  return result.value.live;
}

/** How many machines asked for work for each model lately, by address (null: the node can't say). */
async function hostsAt(url) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLaneHosts", params: [] }), signal: AbortSignal.timeout(5000) });
  const { result, error } = await r.json();
  return error ? null : result;
}

function serveFeed(hello, status, rpc, ask = null, pick = null, profile = null, share = null, chats = null, follow = null, models = null, lending = null) {
  const allow = new Set(["http://localhost:4173", "http://127.0.0.1:4173", ...EXTRA_ORIGINS]);
  const reads = readsOf(rpc);
  const server = http
    .createServer(guarded((req, res) => {
      const origin = req.headers.origin;
      if (origin && allow.has(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
      const url = (req.url || "").split("?")[0];
      if ((url === "/rpc" || url === "/feed/ask" || url === "/feed/picks" || url === "/feed/profile" || url === "/feed/chat" || url === "/feed/holder") && req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" });
        res.end();
      } else if (url === "/rpc" && req.method === "POST") {
        proxyRpc(req, res, reads, () => rpc.node().connection).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      } else if (url === "/feed/ask" && req.method === "GET") {
        serveLog(req, res, ASKS_LOG, "Asks", "No questions have been asked here.");
      } else if (url === "/feed/story" && req.method === "GET") {
        serveLog(req, res, STORY_LOG, "Story", "The story has no record here yet.");
      } else if (url === "/feed/ask" && req.method === "POST") {
        takeAsk(req, res, ask).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      } else if (url === "/feed/picks" && req.method === "GET") {
        serveLog(req, res, PICKS_LOG, "Picks", "No picks have been sent here.");
      } else if (url === "/feed/picks" && req.method === "POST") {
        takePick(req, res, pick).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      } else if (url === "/feed/profiles" && req.method === "GET") {
        serveLog(req, res, PROFILES_LOG, "Profiles", "No profiles have been made here.");
      } else if (url === "/feed/pages" && req.method === "GET") {
        serveLog(req, res, STORY_PAGES ? PAGES_LOG : null, "Pages", "No pages of the story have been posted to Solana from here.");
      } else if (url === "/feed/chat" && req.method === "POST") {
        takeChat(req, res, chats).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      } else if (url === "/feed/chat" && req.method === "GET") {
        if (!chats) sendJson(res, 404, CHAT_CLOSED);
        else if (!rpcAllowed(clientOf(req), 1)) sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
        else sendJson(res, 200, { open: true, ...chats.info() });
      } else if (url === "/feed/chat/events" && req.method === "GET") {
        serveChatEvents(req, res, chats);
      } else if (url === "/feed/holder" && req.method === "POST") {
        takeHolder(req, res, chats && chats.passes).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      } else if (url === "/feed/profile" && req.method === "POST") {
        takeProfile(req, res, profile).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      } else if (url === "/feed/profile" && req.method === "GET") {
        // A wallet's profile: its name, its character and where that is (in line, in the story
        // now, or neither), and what the wallet has done here. A wallet with none is an
        // ordinary answer (every reader's wallet is one at first), so it isn't a 404, which a
        // browser writes into its console as an error.
        const wallet = new URLSearchParams((req.url || "").split("?")[1] || "").get("wallet") || "";
        if (!profile) sendJson(res, 404, { error: "closed", message: "The story isn't taking characters right now." });
        else if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) sendJson(res, 400, { error: "wallet", message: "That isn't a Solana wallet address." });
        else if (!rpcAllowed(clientOf(req), 1)) sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
        else sendJson(res, 200, profile.get(wallet) || { none: true, message: "That wallet has no profile here yet." });
      } else if (req.method === "GET" && SHARED.test(url)) {
        serveShared(req, res, share, SHARED.exec(url));
      } else if (req.method === "GET" && CARD.test(url)) {
        serveCard(req, res, share, CARD.exec(url)).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      } else if (url === "/feed/operators" && req.method === "GET") {
        serveLog(req, res, follow ? OPERATORS_LOG : null, "Operators", "No operator has reported here.");
      } else if (url === "/feed/operators" && req.method === "POST") {
        takeReport(req, res, follow).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      } else if (url === "/feed/models" && req.method === "GET") {
        if (!models) sendJson(res, 404, CHAT_CLOSED);
        else if (!rpcAllowed(clientOf(req), 2)) sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
        else models().then((list) => sendJson(res, 200, list), () => sendJson(res, 502, { error: "node", message: "The node didn't answer; try again in a moment." }));
      } else if (url === "/feed/operators/list" && req.method === "GET") {
        if (!follow) sendJson(res, 404, { error: "closed", message: "Nobody collects operators' reports here." });
        else if (!rpcAllowed(clientOf(req), 2)) sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
        else sendJson(res, 200, withReconnecting({ checked: follow.list(), writers: laneWriters(), pending: [...laneJoining(), ...follow.pending()] }, { startedAt: feed.started, now: Date.now(), lastAsked: (key) => (laneAsked ? laneAsked.last(key) : null) }));
      } else if (url === "/feed/operators/status" && req.method === "GET") {
        const key = new URL(req.url, "http://x").searchParams.get("key") || "";
        if (!LANE || !LANE_OUTSIDE) sendJson(res, 404, { error: "lane", message: "This chain doesn't take requests to join." });
        else if (!rpcAllowed(clientOf(req), 2)) sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
        else if (!isAddress(key)) sendJson(res, 400, { error: "key", message: "That isn't a machine's address." });
        else sendJson(res, 200, { state: joinStatus(laneDataDir(), LANE_OPERATORS, key) });
      } else if ((url === "/feed/operators/link" || url === "/feed/operators/mine") && req.method === "GET") {
        return lendingRoute({ lending, path: url, query: new URL(req.url, "http://x").searchParams, allowed: () => rpcAllowed(clientOf(req), 2) }).then((r) => sendJson(res, r.status, r.body));
      } else if (UPLOAD.test(url) && (req.method === "GET" || req.method === "POST")) {
        // A model's file, from the key that adds models. A piece is checked against a signature.
        if (!LANE) sendJson(res, 404, { error: "lane", message: "This chain doesn't have the model lane." });
        else if (!rpcAllowed(clientOf(req), 5)) sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
        else passUpload(req, res, rpc.url());
      } else if (WORK.test(url) && req.method === "POST") {
        // A machine that writes answers. The node takes a call only from a key it lists.
        if (!LANE) sendJson(res, 404, { error: "lane", message: "This chain doesn't have the model lane." });
        else if (!rpcAllowed(clientOf(req), 1)) sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
        else if (url === "/sync/work/join" && !joinLimited.open(clientOf(req))) sendJson(res, 429, { error: "rate", message: "This address has asked to join a few times already. Try again in an hour." });
        else if (url === "/sync/work/join") {
          const client = clientOf(req);
          passWork(req, res, rpc.url(), (status) => status === 200 && joinLimited.count(client));
        } else if (url === "/sync/work/take" && laneAsked) {
          const key = req.headers["x-neuron-key"];
          passWork(req, res, rpc.url(), (status) => status === 200 && isAddress(key) && laneAsked.note(key, Date.now()));
        } else passWork(req, res, rpc.url());
      } else if ((url === "/sync" || url.startsWith("/sync/")) && req.method === "GET") {
        if (!follow) sendJson(res, 404, { error: "closed", message: "This chain isn't open to operators." });
        else proxySync(req, res, rpc.url);
      } else if (url === "/rpc/info") {
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
        res.end(JSON.stringify(rpc.info()));
      } else if (url === "/feed") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        res.write("retry: 3000\n\n");
        // A reconnecting browser sends the last id it saw (a header, or ?last= from a page that
        // reconnects itself): send only what it missed, if the backlog still has it; otherwise
        // the whole backlog (hello.resume tells it which).
        const query = new URLSearchParams((req.url || "").split("?")[1] || "");
        const last = Number(req.headers["last-event-id"] || query.get("last") || 0);
        const oldest = feed.backlog.length ? feed.backlog[0].seq : feed.seq + 1;
        const resume = last > 0 && last >= oldest - 1 && last <= feed.seq;
        res.write(`data: ${JSON.stringify({ ...hello(), resume })}\n\n`);
        for (const ev of feed.backlog) if (!resume || ev.seq > last) res.write(`id: ${ev.seq}\ndata: ${JSON.stringify(ev)}\n\n`);
        feed.clients.add(res);
        req.on("close", () => feed.clients.delete(res));
      } else if (url === "/health" || url === "/feed/health") {
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
        res.end(JSON.stringify({ ...status(), reads: reads.stats() }));
      } else {
        res.writeHead(404).end();
      }
      return undefined;
    }, (m) => console.error(m)))
    .listen(FEED_PORT, FEED_HOST);
  // Comments keep idle connections open through proxies.
  setInterval(() => {
    for (const res of feed.clients) res.write(": ping\n\n");
  }, 15_000).unref();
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
  // distinct from everyone else's (llm/characters.cjs).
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
    fs.writeFileSync(out, JSON.stringify({ recorded: new Date().toISOString(), events: recorded }));
    console.error(`recorded ${recorded.length} events to ${out}`);
  }
  chain.node.stop();
  process.exit(0);
}

// ---- a chat model: one story session, a question every turn -----------------------------
// The whole cast shares one session on the chain. Its system message says who is in the
// story; each turn appends a question ("What does Ben say to Lily?") and the model answers.
// Only the new tokens are computed: the session keeps its key/value cache (2,048 positions,
// in parts of a few layers). The line is the answer's first quoted speech, or for the
// narrator its first sentences; whatever the line doesn't use is taken back off the session
// (Rewind), so the story the model reads holds only what viewers saw. A turn that comes out
// empty, or echoes a recent line, is drawn again from the same place. A new chapter rewinds to
// the end of the system message and starts from there.
const CHAT_MAX_NEW = 40; // tokens an answer may take; a line is at most two sentences
// Recent words count 1.25 times less (the last 64 positions, punctuation exempt), which keeps a
// small model out of loops; at 1.3 its grammar starts to fray.
const CHAT_SAMPLING = { temp: 1.0, minP: 0.1, repeat: 1.25, repeatWindow: 64 };
const CHAPTER_TURNS = 16; // a small model starts to repeat itself in a long chapter
const CHAT_ROOM = 220; // positions kept free for the next turn; less starts a new chapter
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
const fileSize = (file) => {
  try {
    return fs.statSync(file).size;
  } catch {
    return null;
  }
};
const laneDataDir = () => path.resolve(ROLLUP, process.env.TERMINAL_WORK || "target/terminal", "data");
const laneWriters = () => (LANE && LANE_OUTSIDE ? writers(laneDataDir(), LANE_OPERATORS, LANE_CHANCES) : null);
// When each writer last asked for work, so the Operators list can tell which were working
// before a restart (reconnecting.cjs).
const laneAsked = LANE && LANE_OUTSIDE ? new LastAsked(path.join(laneDataDir(), "asked.json")) : null;
const laneJoining = () => {
  if (!(LANE && LANE_OUTSIDE)) return [];
  try {
    return joining(laneDataDir(), LANE_OPERATORS);
  } catch (e) {
    console.error(`operators: the machines joining can't be read (${e.message})`);
    return [];
  }
};
const joinLimited = joinLimit();
// Refused here, before the chain takes it on for good.
if (LANE_MAX_POSITIONS !== null && !(Number.isInteger(LANE_MAX_POSITIONS) && LANE_MAX_POSITIONS >= 1 && LANE_MAX_POSITIONS <= 2 ** 20)) {
  throw new Error(`LANE_MAX_POSITIONS is how many words one block's answers may hold, a whole number up to ${2 ** 20}, not ${process.env.LANE_MAX_POSITIONS}`);
}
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

/** The story session at `address` on `chain`, ready for the next turn: an answer a stop cut
 *  short is finished first (a session can't be rewound mid-answer). Null if it's gone, or
 *  doesn't start with `systemIds` (the cast changed): a new one is made then. */
async function reattachStory(chain, address, systemIds) {
  const story = await Session.attach(chain.llm, chain.model, new PublicKey(address));
  let st;
  try {
    st = await story.read();
  } catch (_) {
    return null;
  }
  if (st.done === DONE.running) {
    await story.run({ onTokens: () => {} });
    st = await story.read();
  }
  if (st.tokens.length < systemIds.length || systemIds.some((t, i) => st.tokens[i] !== t)) {
    await story.close().catch(() => {});
    return null;
  }
  return story;
}

/** How many of `tokens` it takes to cover the first `chars` characters of their text. */
function tokensFor(story, tokens, chars) {
  const want = Buffer.byteLength(story.text(tokens).slice(0, chars));
  let bytes = 0;
  for (let k = 0; k < tokens.length; k++) {
    if (bytes >= want) return k;
    bytes += story.model.vocab[tokens[k]].length;
  }
  return tokens.length;
}

async function runChat() {
  const saved = loadState();
  const SEED_RUN = saved ? saved.seed : SEED;
  if (saved) Object.assign(feed, { run: saved.run, started: saved.started, seq: saved.seq, backlog: saved.backlog });
  // Stopped (a deploy): tell viewers, end the turn being written, save, and go. Registered
  // before the node starts, so it runs before chain.cjs's own handler.
  let snapshot = null;
  let feedServer = null;
  let now = null; // the turn being written, for the explorer: { n, who, kind }
  let chain = null;
  // Set once a stop begins: from then on a turn that fails (its node is going away) waits for
  // the exit instead of restarting anything.
  let stopping = false;
  const parkIfStopping = () => (stopping ? new Promise(() => {}) : null);
  process.once("SIGTERM", async () => {
    stopping = true;
    if (now) emit({ type: "skip", n: now.n, who: now.who });
    emit({ type: "pause", reason: "update" });
    if (feedServer) stopTaking(feedServer, feed.clients);
    if (snapshot) saveState(snapshot(now ? now.n : null));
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
  // The saved story was written on this very chain (kept across the restart), or on an older one.
  const sameChain = Boolean(saved && !chain.node.fresh && saved.genesis === chain.node.genesis.genesis_blockhash);
  let chainNo = saved ? (sameChain ? saved.chainNo : saved.chainNo + 1) : 1;
  let turnsOnChain = sameChain ? saved.turnsOnChain || 0 : 0;
  if (chain.node.fresh) console.error(`a new chain: ${chain.node.reason}`);
  let turnNow = 0;
  const cast = CAST.map((c) => ({ ...c, likes: [], lines: [], tokens: 0 }));
  const voices = [...cast, { ...NARRATOR, likes: [], lines: [], tokens: 0 }];
  // The system message, computed once per chain: every chapter starts right after it.
  const system = chatSystem(cast);
  const systemIds = [info.bos, ...(await enc.encode(`system\n${system}`))];
  const askIds = (q) => enc.encode(`<|im_end|>\n<|im_start|>user\n${q}<|im_end|>\n<|im_start|>assistant\n`);
  let story = null; // the story session on the current chain (made on its first turn)
  const sessionOf = () => (story ? story.session.toBase58() : null);
  // Who co-signs a voice's turns (its own key), where the chain has post-quantum keys.
  const signersOf = (v) => (chain.keys && chain.keys.voices[v.id] ? [chain.keys.voices[v.id]] : []);
  const signerOf = (v) => signersOf(v).map((k) => k.publicKey.toBase58())[0] || null;
  // Readers' questions, where they're switched on: the line of them, and the two steps the
  // page takes.
  const asks = VISITOR_ASKS ? new Asks({ cast: voices.map((v) => ({ id: v.id, name: v.name })), chain: chain.node.genesis.genesis_blockhash }) : null;
  if (asks && sameChain) asks.restore(saved.asks);
  const asksInfo = () => (asks ? { max: TEXT_MAX, waiting: asks.waiting } : null);
  const askApi = asks && {
    prepare: (body, client) => ({ sign: asks.prepare(body, client) }),
    submit: (body, client) => {
      const a = asks.submit(body, client);
      logAsk({ type: "asked", id: a.id, wallet: a.wallet, to: a.to, text: a.text, chain: asks.chain, message: a.message, signature: a.signature });
      if (profiles) profiles.noteAsk({ type: "asked", id: a.id, wallet: a.wallet, to: a.to, text: a.text });
      emit({ type: "ask", id: a.id, to: a.to, by: a.wallet, text: a.text, waiting: asks.waiting });
      return { ok: true, id: a.id, to: a.to, ahead: asks.ahead(a.id) };
    },
  };
  // The record of the story (see STORY_LOG). If its file can't be opened, the story goes on
  // without one.
  let transcript = null;
  try {
    if (STORY_LOG) transcript = new Transcript(STORY_LOG);
  } catch (e) {
    console.error(`no record of the story is being kept: ${STORY_LOG}: ${e.message}`);
  }
  // The story's pages on Solana, where they're switched on and the story has a record.
  let storyPages = null;
  if (STORY_PAGES && !transcript) console.error("the story's pages aren't being posted: the story has no record here (TERMINAL_STATE)");
  else if (STORY_PAGES) {
    try {
      storyPages = startPages();
    } catch (e) {
      console.error(`the story's pages aren't being posted: ${e.message}`);
    }
  }
  // Readers' picks, where they're switched on and the story has a record. The lines that can be
  // dealt are the newest of the record, on this chain; the log of signed picks says who has
  // already read which.
  let picks = null;
  let picksLog = null;
  if (READER_PICKS && !(transcript && PICKS_LOG)) console.error("picks aren't open: the story has no record here (TERMINAL_STATE)");
  else if (READER_PICKS) {
    try {
      picksLog = new Transcript(PICKS_LOG);
      picks = new Picks({ cast: voices.map((v) => ({ id: v.id, name: v.name })), chain: chain.node.genesis.genesis_blockhash });
      each(STORY_LOG, (e, hash) => { if (e.chain === chainNo) picks.addLine(e, hash); }, picks.limits.window * 2048);
      if (fs.existsSync(PICKS_LOG)) each(PICKS_LOG, (e) => picks.addLogged(e));
      if (sameChain) picks.restore(saved.picks);
    } catch (e) {
      picks = null;
      console.error(`picks aren't open: ${PICKS_LOG}: ${e.message}`);
    }
  }
  const picksInfo = () => (picks ? picks.info() : null);
  const pickApi = picks && {
    deal: (body, client) => picks.deal(body, client),
    prepare: (body) => ({ sign: picks.prepare(body) }),
    submit: (body) => {
      // Counted only once they're in the log: the log is what the picks are.
      const sheet = picks.submit(body);
      if (!picksLog.add({ type: "picks", ...sheet })) throw new PickError("down", "Your picks couldn't be saved just now. Send them again in a minute.", { status: 503 });
      picks.taken(sheet);
      if (profiles) profiles.notePicks(sheet.wallet, sheet.lines);
      return { ok: true, id: sheet.id, ...picks.info() };
    },
  };
  // Readers' profiles and characters, where they're switched on: who each wallet is, the line
  // of characters sent into the story, and the two steps the page takes.
  let profiles = null;
  let profilesLog = null;
  const guests = READER_CHARACTERS
    ? new Guests({
        cast: voices.map((v) => ({ id: v.id, name: v.name })),
        loves: Object.keys(CAST_FILE.topics),
        // A character's welcome goes on its wallet's profile, and into the log. So does every
        // line it says after that, while it stays in the story, and its leaving.
        onEnd: (v) => {
          profiles.noteVisit(v);
          if (profilesLog) profilesLog.add({ type: "visit", wallet: v.wallet, name: v.name, about: v.about, lines: v.lines, ended: v.ended, chain: chainNo });
        },
        onLine: (l) => {
          const said = { wallet: l.wallet, name: l.name, n: l.n, line: l.line, at: chapterAt };
          profiles.noteSaid(said);
          if (profilesLog) profilesLog.add({ type: "said", ...said, chain: chainNo });
        },
        onLeave: (l) => {
          if (profilesLog) profilesLog.add({ type: "left", wallet: l.wallet, name: l.name, why: l.why, said: l.said, chain: chainNo });
        },
      })
    : null;
  // When the chapter being written began: a character's lines in one chapter show together on
  // its reader's profile.
  let chapterAt = new Date().toISOString();
  if (guests) {
    profiles = new Profiles({ line: guests, chain: chain.node.genesis.genesis_blockhash });
    try {
      if (PROFILES_LOG) {
        profilesLog = new Transcript(PROFILES_LOG);
        if (fs.existsSync(PROFILES_LOG)) each(PROFILES_LOG, (e) => profiles.addLogged(e));
      } else console.error("profiles last only until this stops: there is no place to keep them (TERMINAL_STATE)");
      // What each wallet did before: its questions and its picks, from their own logs.
      if (ASKS_LOG && fs.existsSync(ASKS_LOG)) each(ASKS_LOG, (e) => profiles.noteAsk(e));
      if (PICKS_LOG && fs.existsSync(PICKS_LOG)) each(PICKS_LOG, (e) => { if (e.type === "picks") profiles.notePicks(e.wallet, e.lines); });
    } catch (e) {
      console.error(`the profiles' log couldn't be read: ${PROFILES_LOG}: ${e.message}`);
    }
    // A state saved before characters stayed: the characters welcomed then come back into
    // the story, the ones still on their reader's profile.
    if (saved && !guests.restore(saved.guests)) {
      const back = [];
      for (const d of (saved.guests && saved.guests.done) || []) {
        const p = profiles.get(d.wallet);
        if (p && p.character && p.character.name === d.name && guests.stay(d.wallet, p.character, p.name, d.ended)) back.push(d.name);
      }
      if (back.length) console.error(`readers' characters stay in the story now: ${back.join(", ")} came back`);
    }
  }
  // How long a turn has been taking, pause included, so a reader can be told about how long
  // the wait is. Unknown until a turn has been written.
  let turnMs = 0;
  const waitFor = (turns) => (turns === null || turns === undefined || !turnMs ? null : Math.max(10, Math.ceil((turns * turnMs) / 10_000) * 10));
  const guestsInfo = () => (guests ? { ...guests.options(), ...profiles.options(), waiting: guests.waiting } : null);
  /** A wallet's profile for the pages: what profiles.cjs holds, and where its character is. */
  const profileOf = (wallet) => {
    const p = profiles.get(wallet);
    if (!p) return null;
    const s = p.character ? guests.status(wallet) : null;
    // What shares its latest visit, if that visit has a line to show: the link (on this
    // server) and the words the post starts with.
    const latest = momentOf(profiles.visitAt(wallet));
    const share = latest ? { path: `/feed/share/${wallet}/${latest.n}`, text: postFor(latest) } : undefined;
    return { ...p, share, visit: s && { state: s.state, staying: s.staying, ahead: s.ahead, wait: s.state === "waiting" ? waitFor(s.turns) : undefined, lines: s.state === "now" ? s.lines : s.last ? s.last.lines : undefined, was: s.last ? s.last.name : undefined, again: s.again } };
  };
  // A visit, shared: the page a shared link opens and the picture it shows (card.cjs).
  const cards = guests ? new Cards({ log: (m) => console.error(m) }) : null;
  if (cards) cards.check().catch(() => {});
  const shareApi = guests && {
    page: (wallet, n) => {
      const visit = profiles.visitAt(wallet, n);
      const moment = momentOf(visit);
      return sharePage({
        site: SITE_URL,
        to: `/profile/?wallet=${wallet}`,
        url: `${SITE_URL}/feed/share/${wallet}${visit ? `/${visit.n}` : ""}`,
        image: moment && cards.ready ? `${SITE_URL}/feed/card/${wallet}/${visit.n}.png` : null,
        moment,
      });
    },
    card: (wallet, n) => {
      const visit = profiles.visitAt(wallet, n);
      return visit ? cards.picture(`${wallet}/${visit.n}`, momentOf(visit)) : Promise.resolve(null);
    },
  };
  const profileApi = guests && {
    prepare: (body, client) => ({ sign: profiles.prepare(body, client) }),
    submit: (body, client) => {
      // Counted only once it's in the log, where there is one: the log is what the profiles are.
      const entry = profiles.check(body, client);
      if (profilesLog && !profilesLog.add(entry)) throw new ProfileError("down", "Your profile couldn't be saved just now. Send it again in a minute.", { status: 503 });
      const p = profiles.apply(entry);
      const here = guests.staying(entry.wallet);
      if (entry.visit) {
        // Its character in the story, if it has one there, leaves: the new one comes in.
        guests.join(entry.wallet, p.character, p.name);
        emit({ type: "guest", waiting: guests.waiting });
      } else if (here && !sameSheet(here.guest, p.character)) {
        // Changed and not sent in: the character in the story is no longer this reader's.
        guests.leave(entry.wallet, "changed");
      } else if (here) here.guest.by = p.name || null;
      shareReaders();
      return { ok: true, id: entry.id, profile: profileOf(entry.wallet) };
    },
    get: (wallet) => profileOf(wallet),
  };
  // Operators, where they're switched on and the chain carries on (a chain that starts fresh
  // every so often has nothing to follow for long). Their reports go in a log like the others.
  let operators = null;
  let operatorsLog = null;
  if (OPERATORS && !(KEEP_CHAIN && OPERATORS_LOG)) console.error("operators' reports aren't taken: that needs --keep-chain, a chain that carries on");
  else if (OPERATORS) {
    try {
      operatorsLog = new Transcript(OPERATORS_LOG);
      // What our own node has at a slot, asked the way the explorer asks.
      const nodeCall = async (method, params) => {
        const r = await fetch(chain.node.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(5_000) });
        return (await r.json()).result;
      };
      operators = new Operators({
        chain: chain.node.genesis.genesis_blockhash,
        tip: () => nodeCall("getSlot", []),
        block: async (slot) => {
          const b = await nodeCall("getBlock", [slot, { transactionDetails: "none", rewards: false }]);
          return b && b.neuron ? { blockhash: b.blockhash, stateRoot: b.neuron.stateRoot } : null;
        },
        limits: { oddAfter: OPERATORS_ODD_AFTER },
      });
      if (fs.existsSync(OPERATORS_LOG)) each(OPERATORS_LOG, (e) => operators.addLogged(e));
    } catch (e) {
      operators = null;
      console.error(`operators' reports aren't taken: ${OPERATORS_LOG}: ${e.message}`);
    }
  }
  const followApi = operators && {
    take: async (body, client) => {
      if (operatorsLog.bytes >= OPERATORS_LOG_MAX) throw new OperatorError("log", "This server's log of reports is full. Reports aren't taken for now.", { status: 503 });
      let entry;
      try {
        entry = await operators.take(body, client);
      } catch (e) {
        if (e instanceof OperatorError) throw e;
        // The node didn't answer (it is restarting, say): the operator's node sends its next report anyway.
        throw new OperatorError("down", "The chain isn't answering right now. The next report will do.", { status: 503 });
      }
      // Counted only once it's in the log: the log is what the reports are.
      if (!operatorsLog.add(entry)) throw new OperatorError("down", "The report couldn't be saved just now. The next one will do.", { status: 503 });
      operators.taken(entry);
      return { ok: true, id: entry.id, agrees: entry.agrees, ...operators.info() };
    },
    list: () => operators.list(),
    pending: () => operators.pending(),
  };
  const keep = (entry) => {
    if (!transcript) return false;
    const whole = { chain: chainNo, ...entry };
    const kept = transcript.add(whole);
    // A line that's in the record can be dealt to readers, under its hash there.
    if (kept && picks) picks.addLine(whole, transcript.head);
    return kept;
  };
  // What it takes to follow the entries after it: the chain, the model, what the model is told
  // before the first question of every chapter (`system`), how its words are drawn, and the
  // turn that comes next.
  const keepStart = (turn) => keep({ type: "start", genesis: chain.node.genesis.genesis_blockhash, program: chain.node.program.toBase58(), model: { name: info.name, sha256: info.fingerprint }, system, sampling: { ...CHAT_SAMPLING, maxNew: CHAT_MAX_NEW }, next: turn });
  if (sameChain && saved.session) {
    story = await reattachStory(chain, saved.session, systemIds);
    console.error(story ? `the story session ${saved.session} carries on` : `the story session ${saved.session} can't carry on: starting a new one`);
  }

  const modelInfo = () => ({
    name: info.name,
    sha256: info.fingerprint,
    bytes: info.blob_len,
    parts: chain.model.parts.map((p) => p.toBase58()),
    program: chain.node.program.toBase58(),
    modelAccount: chain.model.address.toBase58(),
    rpc: chain.node.url,
    // Placed in the chain's first block, not uploaded; all voices share one session.
    genesis: true,
    shared: true,
    // The chain carries on across restarts (snapshots), instead of starting fresh.
    kept: KEEP_CHAIN,
  });
  const hello = () => ({
    type: "hello",
    run: feed.run,
    chain: chainNo,
    model: modelInfo(),
    cast: voices.map((v) => ({ id: v.id, name: v.name, handle: v.handle, color: v.color, persona: v.id === "narrator" ? null : storyPersona(v), session: sessionOf(), signer: signerOf(v), lines: v.spoken || 0, tokens: v.tokens, traits: v.likes })),
    started: new Date(feed.started).toISOString(),
    // Whether readers can ask the cast a question, how long one may be and how many wait.
    asks: asksInfo(),
    // Whether readers can send picks on the story's lines, and how many have been sent.
    picks: picksInfo(),
    // Whether readers can make a profile and put a character of their own into the story:
    // the lists it is made from, how long a name may be, and how many wait.
    guests: guestsInfo(),
    // The readers' characters in the story, for the cast beside it (guests.cjs, listing).
    readers: guests ? guests.listing() : undefined,
  });
  // The pages are told when the readers' characters in the story change: one comes in, is
  // welcomed, leaves or is renamed by its reader, or a new chapter changes who plays. Their
  // lines are counted on each line's own event (`guest.said`).
  let readersSaid = "";
  const shareReaders = () => {
    if (!guests) return;
    const readers = guests.listing();
    const now = JSON.stringify(readers.map((r) => [r.wallet, r.name, r.by, r.playing, Boolean(r.arriving)]));
    if (now === readersSaid) return;
    readersSaid = now;
    emit({ type: "readers", readers });
  };
  const recentTurns = [];
  const rpcInfo = () => ({
    chain: chainNo,
    // What registering this chain on Solana needs (neuron-node init-settlement).
    genesis: { blockhash: chain.node.genesis.genesis_blockhash, stateRoot: chain.node.genesis.genesis_state_root, time: chain.node.genesis.genesis_time },
    settlement: SETTLEMENT ? { chainId: SETTLEMENT.chain_id, everyBlocks: SETTLEMENT.every_blocks } : null,
    program: chain.node.program.toBase58(),
    model: chain.model.address.toBase58(),
    modelName: info.name,
    parts: chain.model.parts.map((p) => p.toBase58()),
    sha256: info.fingerprint,
    session: sessionOf(),
    // On a chain with the model lane, where the story is a lane conversation (absent otherwise).
    lane: LANE || undefined,
    // The Step path's cache accounts; a lane conversation has none (its answers are in the
    // conversation's own account, `session`).
    cacheParts: story && story.kv ? story.kv.map((k) => k.toBase58()) : [],
    now,
    turnsOnChain,
    cast: voices.map((v) => ({ id: v.id, name: v.name, handle: v.handle, session: sessionOf(), signer: signerOf(v), lines: v.spoken || 0, linesOnChain: v.chainLines || 0 })),
    // Post-quantum keys, where the chain has them: the program, the block it's there from
    // (0: since genesis; replaying the chain needs this number), the story's key (the
    // session's authority) and who pays for Steps. Each voice's own key is its `signer` above.
    keys: chain.keys ? { program: pq.PROGRAM_ID.toBase58(), scheme: "ML-DSA-44", from: chain.keys.from, story: chain.keys.story.toBase58(), steps: chain.keys.steps.toBase58() } : null,
    asks: asksInfo(),
    // The record of the story at /feed/story: its length and the hash of its last entry.
    record: transcript ? transcript.info() : null,
    // The story's pages on Solana: the program, the record's account there, how many pages
    // this run has posted, the last of them, and what went wrong if the last try failed.
    pages: storyPages ? storyPages.info() : null,
    // Readers' picks at /feed/picks: how many lines a sheet holds, the counts so far, and the
    // log's length and the hash of its last entry.
    picks: picks ? { ...picks.info(), record: picksLog.info() } : null,
    // Readers' profiles and characters: how many profiles there are, how many characters wait
    // for their visit and how many were sent in since the start, and the profiles' log (its
    // length and the hash of its last entry).
    // `pictures`: whether a shared visit gets a picture of its own here (card.cjs).
    guests: guests ? { profiles: profiles.count, waiting: guests.waiting, staying: guests.present.length, sent: guests.sent, pictures: cards.ready, record: profilesLog ? profilesLog.info() : null } : null,
    // Operators at /feed/operators: how many copies of this chain have reported, how many
    // are running, the reports taken, and the log's length and the hash of its last entry.
    operators: operators ? { ...operators.info(), record: operatorsLog.info() } : null,
    turns: recentTurns,
  });
  // Readers' own terminals, where they're switched on: their sessions are on this chain, at a
  // shorter context than the story's (chats.cjs LIMITS.maxSeq), and follow it when it restarts.
  let chats = null;
  let modelsApi = null;
  let lendingApi = null;
  let gateFeed = null;
  if (READER_TERMINAL) {
    const list = readerModels(MODEL, info.name);
    const liveIds = new Set();
    const addressOf = (entry) => (entry.address ? new PublicKey(entry.address) : chain.model.address);
    const log = (m) => console.error(m);
    const encoders = new Map([[MODEL, enc]]);
    const rooms = [];
    const open = async (e, i, room, info, tokens) => {
      const backend = chainBackend({ chain: () => chain, llm: () => chain.chatsLlm, info, enc: tokens, file: readerSessionsFile(READER_SESSIONS, e.id, i), Session, name: e.name, address: () => addressOf(e), ...(e.system ? { system: e.system } : {}) });
      await backend.init();
      room.chats = new Chats(backend, { log });
    };
    for (const [i, e] of list.entries()) {
      const room = { id: e.id, name: e.name, line: e.line, holders: e.holders === true, chats: null };
      rooms.push(room);
      if (e.address) continue; // a model added to the lane: opened once it's live (openAdded, below)
      if (!encoders.has(e.model)) encoders.set(e.model, new Encoder(e.model));
      await open(e, i, room, chatInfo(e.model, { maxSeq: CHAT_LIMITS.maxSeq }), encoders.get(e.model));
    }
    // A model with an address is one added to the chain's lane after it began. Its file is the
    // node's own copy (data/models/<address>.nllm), there once the model is live, so nothing but
    // its tokenizer has to come with this driver. It is read in the background, since a model of
    // 4 GB takes a while and the story goes on meanwhile, and the model is offered once it's open.
    // A try that fails is made again after five minutes.
    const nodeCopy = (e) => path.join(path.resolve(ROLLUP, process.env.TERMINAL_WORK || "target/terminal"), "data", "models", `${e.address}.nllm`);
    const tried = new Map(); // id -> when opening it last started or failed
    const opening = new Set(); // ids being opened now
    const openAdded = async (e, i, room) => {
      const info = await chatInfoLater(e.model, { maxSeq: CHAT_LIMITS.maxSeq, blob: nodeCopy(e) });
      const tokens = encoders.get(e.model) || new Encoder(e.model);
      // The tokenizer here has to be this model's: a line it splits up reads back the same
      // through the model's own vocabulary.
      const line = "Hello, world. 123";
      const back = Buffer.concat((await tokens.encode(line)).map((t) => Buffer.from(info.vocab[t] || []))).toString();
      if (back !== line) {
        if (!encoders.has(e.model)) tokens.close();
        throw new Error(`the tokenizer named ${e.model} isn't the one of the model at ${e.address}`);
      }
      encoders.set(e.model, tokens);
      await open(e, i, room, info, tokens);
      console.error(`${e.id} (${e.address}) is open on readers' terminals`);
    };
    const openLive = () => {
      for (const [i, e] of list.entries()) {
        const room = rooms[i];
        if (!e.address || room.chats || opening.has(e.id) || !liveIds.has(e.id)) continue;
        if (tried.has(e.id) && Date.now() - tried.get(e.id) < 5 * 60_000) continue;
        tried.set(e.id, Date.now());
        opening.add(e.id);
        openAdded(e, i, room)
          .catch((err) => {
            tried.set(e.id, Date.now());
            console.error(`${e.id} can't be opened on readers' terminals yet: ${err.message}`);
          })
          .finally(() => opening.delete(e.id));
      }
    };
    const refreshLive = async () => {
      try {
        const addresses = LANE ? new Set((await laneModelsAt(chain.node.url)).map((m) => m.model)) : null;
        liveIds.clear();
        for (const e of list) if (!addresses || addresses.has(addressOf(e).toBase58())) liveIds.add(e.id);
        if (LANE) openLive();
      } catch (e) {
        console.error(`couldn't ask which models are live: ${e.message}`);
      }
    };
    if (!LANE) for (const e of list) if (e.address) console.error(`${e.id} has an address, which only a model added to the model lane has: it isn't offered on this chain`);
    // Who holds NEURON, asked of Solana when a wallet signs in and again while its pass is in
    // use; only where the list keeps a model for holders.
    const held = list.filter((e) => e.holders === true);
    const access = new Access(GATE_ACCESS_FILE, { log: (m) => console.error(m) });
    const gated = (room) => access.of("models", room.id, room.holders ? "gated" : "free") === "gated";
    let passes = null;
    if (held.length || GATE_ACCESS_FILE) {
      if (!isAddress(HOLDERS_MINT)) throw new Error(`HOLDERS_MINT is a token's mint address on Solana, not ${HOLDERS_MINT}`);
      const plan = gatePlan(process.env);
      const gate = plan.rule;
      if (plan.problem) console.error(`wallet gate (${plan.mode}): ${plan.problem}`);
      for (const note of plan.notes) console.error(`wallet gate: ${note}`);
      let watcher = null;
      passes = holdersFor(plan, {
        chain: () => chain.node.genesis.genesis_blockhash,
        mint: HOLDERS_MINT,
        price: () => tokenPrice(HOLDERS_PRICE_URL, HOLDERS_MINT),
        seenFile: STATE_FILE ? path.join(path.dirname(STATE_FILE), "wallets-seen.txt") : null,
        passesFile: STATE_FILE ? path.join(path.dirname(STATE_FILE), "holder-passes.json") : null,
        locksFile: STATE_FILE ? path.join(path.dirname(STATE_FILE), "holder-locks.json") : null,
        onWatch: (wallet) => (watcher ? watcher.watch(wallet) : false),
        onChange: (wallet, ok) => console.error(`gate: a wallet ${ok ? "passes again" : "no longer passes"}`),
        log: (m) => console.error(m),
      });
      if (plan.mode === "watched") {
        const providers = plan.providers.map((p) => wsProvider({ ...p, mint: HOLDERS_MINT }));
        watcher = new BalanceFeed({ providers, holders: passes, log: (m) => console.error(m) });
        await watcher.start();
        setInterval(() => watcher.tick().catch((e) => console.error(`gate: ${e.message}`)), 5000).unref();
        gateFeed = watcher;
      }
      setInterval(() => passes.reprice().catch((e) => console.error(`gate: ${e.message}`)), gate.priceMs).unref();
      const token = HOLDERS_MINT === NEURON_MINT ? "NEURON" : `the token ${HOLDERS_MINT}`;
      const amount = `${gate.testDay ? `${gate.minNeuron} for ${gate.testDayMs / 3600_000} hours after a wallet first signs in, then ` : ""}at least $${gate.minUsd} of it, priced by ${hostOf(HOLDERS_PRICE_URL)}`;
      console.error(`wallet gate for wallets holding ${token} (${amount}), ${plan.mode === "closed" ? "no provider, so gated models stay closed" : `${plan.mode} through ${plan.providers.map((p) => p.name).join(" and ")}`}; gated: ${list.filter(gated).map((e) => e.id).join(", ") || "none"}`);
    }
    if (LANE_GATE_KEY) {
      if (!passes) throw new Error("The gate key (LANE_GATE_KEY_FILE or LANE_GATE_KEY) needs the wallet gate: set GATE_PROVIDERS, or HOLDERS_RPC_URL, and a model or tool kept for holders");
      lendingApi = new Lending({ dataDir: laneDataDir(), first: LANE_OPERATORS, chances: LANE_CHANCES, holders: passes, access, chain: () => chain.node.genesis.genesis_blockhash, key: LANE_GATE_KEY, log: (m) => console.error(m) });
      const tell = () => lendingApi.push(chain.node.url).catch((e) => console.error(`lending: ${e.message}`));
      setInterval(tell, LANE_GATE_EVERY_MS).unref();
      tell();
      console.error(`lending: ${LANE_GATE_KEY.publicKey.toBase58()} tells the node every ${LANE_GATE_EVERY_MS / 1000} seconds which linked wallets pass the gate`);
    }
    await refreshLive();
    setInterval(refreshLive, 10_000).unref();
    const offered = LANE ? list : list.filter((e) => !e.address);
    let listed = { at: 0, value: null };
    modelsApi = async () => {
      if (Date.now() - listed.at > 5000) {
        const live = LANE ? new Set((await laneModelsAt(chain.node.url)).map((m) => m.model)) : null;
        const hosts = LANE ? await hostsAt(chain.node.url).catch(() => null) : null;
        const sizes = Object.fromEntries(offered.map((e) => addressOf(e).toBase58()).map((a) => [a, fileSize(path.join(laneDataDir(), "models", `${a}.nllm`))]));
        listed = { at: Date.now(), value: { window: hosts ? hosts.withinSecs : null, models: listModels({ list: offered, live, hosts: hosts && hosts.value, addressOf: (e) => addressOf(e).toBase58(), sizes }) } };
      }
      return listed.value;
    };
    chats = new ChatRooms(rooms, { live: () => liveIds, passes, gated });
    setInterval(() => chats.sweep(), 60_000).unref();
    console.error(`readers' terminals are open with ${rooms.length} model${rooms.length === 1 ? "" : "s"} (${list.map((e) => e.id).join(", ")}): ${CHAT_LIMITS.slots} sessions each of ${CHAT_LIMITS.maxSeq} positions, ${CHAT_LIMITS.running} replies at a time` + (READER_SESSIONS ? `; their addresses kept beside ${READER_SESSIONS}` : ""));
  }
  const status = () => ({ status: "ok", run: feed.run, turn: turnNow, chain: chainNo, turnsOnChain, kept: KEEP_CHAIN, clients: feed.clients.size, asksWaiting: asks ? asks.waiting : null, guestsWaiting: guests ? guests.waiting : null, readerTerminal: chats ? chats.info() : null, holders: chats && chats.passes ? { ...chats.passes.info(), feed: gateFeed ? gateFeed.status() : null } : null, uptimeSeconds: Math.round((Date.now() - feed.started) / 1000) });
  const rotate = async (reason) => {
    chain.node.stop();
    await chain.node.done;
    chain = await bootChatChain(info);
    if (KEEP_CHAIN && !chain.node.fresh) {
      // The same chain, restarted from its snapshot: the story session is still there.
      const at = story ? story.session.toBase58() : null;
      story = at ? await reattachStory(chain, at, systemIds) : null;
      console.error(`chain ${chainNo} restarted (${reason})`);
      // The failed turn may have left part of a question or answer in the story: start the
      // chapter over from the setup.
      if (story) newChapter();
      return;
    }
    story = null;
    chainNo += 1;
    turnsOnChain = 0;
    if (asks) asks.chain = chain.node.genesis.genesis_blockhash;
    if (picks) picks.reset(chain.node.genesis.genesis_blockhash);
    if (profiles) profiles.chain = chain.node.genesis.genesis_blockhash;
    if (operators) operators.reset(chain.node.genesis.genesis_blockhash);
    for (const v of voices) v.chainLines = 0;
    recentTurns.length = 0;
    keepStart(turnNow);
    emit({ type: "chain", chain: chainNo, reason, model: modelInfo(), cast: hello().cast });
    console.error(`chain ${chainNo} (${reason}): ${info.name} at genesis on ${chain.node.url}`);
  };

  if (RECORD) emit(hello());
  else feedServer = serveFeed(hello, status, { url: () => chain.node.url, node: () => chain.node, info: rpcInfo }, askApi, pickApi, profileApi, shareApi, chats, followApi, modelsApi, lendingApi);
  console.error(`${info.name} (${info.fingerprint.slice(0, 16)}…) at genesis on ${chain.node.url}; feed ${RECORD ? "recording to " + RECORD : `http://${FEED_HOST}:${FEED_PORT}/feed`}` + (PAUSE_MS ? `; ${PAUSE_MS} ms between turns` : "") + (KEEP_CHAIN ? `; one chain, kept in ${process.env.TERMINAL_WORK || "target/terminal"}` + (SETTLEMENT ? `, checkpointed to Solana every ${SETTLEMENT.every_blocks} blocks` : "") : Number.isFinite(SEASON_TURNS) ? `; fresh chain every ${SEASON_TURNS} turns` : ""));

  const lines = [];
  let last = null;
  let chapter = 1;
  let chapterTurn = 0; // turns in this chapter so far; 0 starts it
  let opening = null;
  // Where the story stopped: the narrator's last line before this chapter, which the chapter's
  // first question begins with (SO_FAR).
  let sofar = null;
  let lastNarration = null; // the narrator's latest line in the chapter being written
  const newChapter = () => {
    // The chapter that ends hands on its last narration. One the narrator never wrote in (a
    // stop or a failed turn came first) leaves what was carried as it is.
    if (lastNarration) sofar = lastNarration;
    lastNarration = null;
    chapter += 1;
    chapterTurn = 0;
    chapterAt = new Date().toISOString();
    opening = chapterOpening(CAST_FILE.openings, chapter, SEED_RUN);
    emit({ type: "chapter", chapter, opening });
    keep({ type: "chapter", chapter, opening, sofar: (SO_FAR && sofar) || undefined });
  };
  const growLikes = (n) => {
    if (n % 6 !== 0) return;
    const changed = updateLikes(cast, CAST_FILE.topicOf);
    if (changed.length) emit({ type: "cast", changed, cast: hello().cast });
  };
  // A reader's character as a voice of the story: one for each character, kept while it is in
  // the story, so whose turn comes next works for it as for the friends.
  const guestVoices = new Map();
  const voiceFor = (g) => {
    let v = guestVoices.get(g.wallet);
    if (!v || v.name !== g.name) {
      v = { id: "guest", name: g.name, handle: g.name.toLowerCase(), color: "guest", likes: [], lines: [], tokens: 0, guest: g };
      guestVoices.set(g.wallet, v);
      if (guestVoices.size > 200) for (const w of [...guestVoices.keys()]) if (!guests.staying(w)) guestVoices.delete(w);
    }
    v.guest = g;
    return v;
  };
  let failures = 0;
  let narrations = SEED_RUN; // which narrator question comes next
  let next = 1; // the turn to write next
  snapshot = (turn) => ({
    version: STATE_VERSION,
    model: MODEL,
    seed: SEED_RUN,
    savedAt: new Date().toISOString(),
    run: feed.run,
    started: feed.started,
    seq: feed.seq,
    backlog: feed.backlog,
    n: turn ?? next,
    chapter,
    sofar,
    lastNarration,
    narrations,
    chainNo,
    // The chain and story session it's on, so a restart on the same chain carries on with them.
    genesis: chain.node.genesis.genesis_blockhash,
    session: sessionOf(),
    turnsOnChain,
    last: last ? last.id : null,
    voices: voices.map((v) => ({ id: v.id, likes: v.likes, lines: v.lines, spoken: v.spoken || 0, tokens: v.tokens, spokeAt: v.spokeAt ?? null, chainLines: v.chainLines || 0 })),
    lines: lines.slice(-200),
    asks: asks ? asks.toJSON() : undefined,
    picks: picks ? picks.toJSON() : undefined,
    guests: guests ? guests.toJSON() : undefined,
  });
  keepStart(saved ? saved.n : next);
  if (saved) {
    for (const s of saved.voices) {
      const v = voices.find((x) => x.id === s.id);
      if (v) Object.assign(v, { likes: s.likes, lines: s.lines, spoken: s.spoken, tokens: s.tokens, spokeAt: s.spokeAt ?? undefined, chainLines: sameChain ? s.chainLines || 0 : 0 });
    }
    lines.push(...saved.lines);
    chapter = saved.chapter;
    // The chapter the stop cut short hands on its last narration, like any other.
    sofar = saved.lastNarration || saved.sofar || null;
    narrations = saved.narrations;
    last = voices.find((v) => v.id === saved.last) || null;
    next = saved.n;
    // Back after a stop, on the same chain (kept) or a new one; a new chapter either way.
    emit({ type: "chain", chain: chainNo, reason: "update", kept: sameChain, model: modelInfo(), cast: hello().cast });
    newChapter();
    console.error(`picked up the story at turn ${next}, chapter ${chapter} (saved ${saved.savedAt})`);
  }
  for (let n = next; n <= TURNS; n++) {
    turnNow = n;
    const began = Date.now();
    const starts = chapterTurn === 0 || !story;
    // A reader's character being welcomed, if one is under way or next in line (never on the
    // turn that opens a chapter): its welcome takes the next turns. The narrator brings it in,
    // it says a line, and a friend welcomes it (guests.cjs). A turn that fails and is written
    // again gets the same step of the same welcome.
    const visit = guests && !starts ? guests.turn(chapter) : null;
    // The readers' characters that play in this chapter. Each has stayed since its welcome and
    // takes turns like the friends, who talk to it too.
    const playing = guests ? guests.playing(chapter).map((e) => voiceFor(e.guest)) : [];
    const speakers = [...cast, ...playing];
    // The narrator opens each chapter and comes in every third turn of it.
    const narrate = starts || (visit ? visit.step === "arrives" : chapterTurn % 3 === 0);
    // A welcome is the friends' to give, so while one is under way only they speak.
    const pool = (visit ? cast : speakers).filter((c) => c !== last).sort((a, b) => (a.spokeAt ?? -1) - (b.spokeAt ?? -1) || ((n + SEED_RUN) % 2 ? 1 : -1));
    // A reader's question comes first, if one waits for someone who may speak now (the
    // narrator on a narrator's turn; never the turn that opens a chapter). It stays in line
    // until its turn ends, so a turn that fails and is written again asks it again.
    const asked = asks && !starts && !visit ? asks.pick(narrate ? [NARRATOR.id] : pool.filter((c) => !c.guest).map((c) => c.id)) : null;
    // The character being welcomed speaks for itself on its own turn.
    const guestVoice = visit && visit.step === "speaks" ? voiceFor(visit.guest) : null;
    const who = narrate ? voices[voices.length - 1] : guestVoice || (asked ? pool.find((c) => c.id === asked.to) : pool[0]);
    // Whoever spoke last is spoken to, if they're still in the chapter. A character being
    // welcomed speaks to one of the friends, and the friend who answers speaks to it.
    const to = visit && visit.step === "answered" ? { name: visit.guest.name } : last && last !== who && (guestVoice ? cast : speakers).includes(last) ? last : cast.find((c) => c !== who);
    const kind = narrate ? "narration" : "speech";
    const question = starts
      ? chapterAsk(cast, opening, SO_FAR ? sofar : null, playing.map((v) => v.guest))
      : visit
        ? visit.step === "arrives" ? guestArrives(visit.guest) : visit.step === "speaks" ? guestSays(visit.guest, to, visit.again) : guestAnswered(who, visit.guest)
        : asked ? readerAsk(kind, who, asked.text) : who.guest ? guestTalks(who.guest, to) : turnAsk(kind, who, to, CAST_FILE.narration, narrations++);
    const ask = asked ? { id: asked.id, by: asked.wallet, text: asked.text } : undefined;
    // On the events and in the record of a reader's character's turns: whose character (its
    // name, the wallet it belongs to and the name on that wallet's profile), and which step of
    // its welcome, or "in" once it has stayed. `name` is the speaker's, on a reader's
    // character's own line (it isn't one of the cast).
    const theirs = visit ? visit.guest : who.guest || null;
    const guest = theirs ? { name: theirs.name, about: theirs.about, step: visit ? visit.step : "in", wallet: theirs.wallet, by: theirs.by || undefined } : undefined;
    const name = who.guest ? who.name : undefined;
    shareReaders();
    // What a turn took, pause included, kept as a moving average for the wait a reader is told.
    const timed = () => { turnMs = turnMs ? turnMs * 0.8 + (Date.now() - began) * 0.2 : Date.now() - began; };
    const seed = (SEED_RUN * 1000003 + n * 7919) >>> 0;

    let r;
    let steps = 0;
    let line = "";
    let kept = 0;
    let promptTx;
    // Why each draw that wasn't used wasn't: "empty", "echo" or "blocked".
    const dropped = [];
    // The blocks of this line: from its question to the last word taken back.
    let slots;
    try {
      // Rarely: tops up the key that pays for Steps (before the line's own blocks begin).
      if (chain.keys) await chain.llm.fundStepPayer();
      // The newest block is already made: this line's first transaction lands in the next one.
      const firstSlot = (await chain.node.connection.getSlot("processed")) + 1;
      now = { n, who: who.id, kind };
      const prompt = await askIds(question);
      emit({ type: "turn", n, chapter, who: who.id, name, kind, seed, promptTokens: prompt.length, question, ask, guest });
      if (!story) {
        story = await Session.create(chain.llm, chain.model, { prompt: [...systemIds, ...prompt], maxNew: CHAT_MAX_NEW, sampling: { ...CHAT_SAMPLING, seed }, cosigners: signersOf(who) });
        promptTx = story.lastTx;
      } else {
        if (starts) await story.rewind(systemIds.length);
        promptTx = await story.append(prompt, CHAT_MAX_NEW, signersOf(who));
      }
      const replyStart = (await story.read()).nPrompt;
      // An answer that repeats the question or a recent line is drawn again; one that still
      // does after three draws passes, so a copy never enters the story (the model, once it
      // sees itself copying, copies more).
      // The narrator's own last few lines too, which fall further back.
      const narration = lines.filter((l) => l.who === "narrator").slice(-4).map((l) => l.text);
      const recent = [question, ...lines.slice(-8).map((l) => l.text), ...narration];
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) {
          // Drawn again from the same place: the generator has moved on, so it comes out new.
          emit({ type: "retry", n, seed });
          await story.rewind(replyStart - 1);
          await story.append(prompt.slice(-1), CHAT_MAX_NEW, signersOf(who));
        }
        const decoder = new TextDecoder("utf-8");
        let raw = "";
        let shown = "";
        let workAt = 0;
        r = await story.run({
          onProgress: ({ sent, writing }) => {
            if (Date.now() - workAt < 1000) return;
            workAt = Date.now();
            emitLive({ type: "work", n, phase: writing ? "writing" : "reading", txs: steps + sent, again: attempt > 0, lane: LANE || undefined });
          },
          onTokens: (ts) => {
            raw += decoder.decode(Buffer.concat(ts.map((t) => chain.model.vocab[t])), { stream: true });
            const { line: so } = chatLine(raw, kind, who.name, false);
            if (so.length > shown.length && so.startsWith(shown)) {
              emit({ type: "text", n, text: so.slice(shown.length) });
              shown = so;
            }
          },
        });
        steps += r.sent;
        const res = chatLine(story.text(r.tokens), kind, who.name, r.done === DONE.ended);
        // An answer to a reader is held to what a reader may ask (the model repeats what it's told).
        const why = !res.line ? "empty" : isEcho(res.line, recent) ? "echo" : (asked || visit || playing.length) && blocked(res.line) ? "blocked" : null;
        line = why ? "" : res.line;
        kept = tokensFor(story, r.tokens, res.keep);
        if (line) break;
        dropped.push(why);
      }
      // The story keeps only what the line used (an empty turn keeps nothing of its answer).
      if (!line) kept = 0;
      if (kept < r.tokens.length) await story.rewind(replyStart + kept);
      slots = [firstSlot, await chain.node.connection.getSlot("processed")];
      now = null;
    } catch (e) {
      await parkIfStopping();
      now = null;
      failures += 1;
      console.error(`turn ${n} failed (${failures}/${MAX_FAILURES}): ${e && e.message ? e.message : e}`);
      emit({ type: "skip", n, who: who.id });
      if (failures >= MAX_FAILURES) throw e;
      await rotate("recovering from a failed turn");
      n -= 1;
      continue;
    }
    failures = 0;
    chapterTurn += 1;
    if (!line) {
      // A passed turn still counts as theirs, so someone else speaks next.
      if (!narrate) {
        last = who;
        who.spokeAt = n;
      }
      // The reader's question gets one more turn, then it's let go.
      const again = asked ? asks.passed(asked.id) : false;
      if (asked && !again) logAsk({ type: "unanswered", id: asked.id, wallet: asked.wallet, n });
      if (visit) guests.passed();
      emit({ type: "pass", n, who: who.id, name, stepTxs: steps, slots, session: sessionOf(), promptTx, ask: ask && { ...ask, again }, guest });
      keep({ type: "pass", n, chapter, opens: starts || undefined, who: who.id, name, kind, question, seed, dropped, stepTxs: steps, slots, promptTx, session: sessionOf(), ask: ask && { ...ask, again }, guest });
      console.error(`${String(n).padStart(4)} ${who.handle.padEnd(6)} (no line after 3 tries)`);
      growLikes(n);
      next = n + 1;
      saveState(snapshot());
      if (PAUSE_MS) await sleep(PAUSE_MS);
      timed();
      continue;
    }
    turnsOnChain += 1;
    lines.push({ who: who.id, name: who.name, text: line });
    who.lines.push(line);
    who.spoken = (who.spoken || 0) + 1;
    who.chainLines = (who.chainLines || 0) + 1;
    who.tokens += kept;
    if (!narrate) {
      last = who;
      who.spokeAt = n;
    }
    if (asked) {
      asks.answered(asked.id);
      logAsk({ type: "answered", id: asked.id, wallet: asked.wallet, n, who: who.id, line, promptTx, slots, chain: asks.chain });
      if (profiles) profiles.noteAsk({ type: "answered", id: asked.id, wallet: asked.wallet, n, line });
    }
    if (visit) guests.wrote({ n, who: narrate ? null : who.name, line });
    else if (!narrate) {
      // A line said by or to a reader's character in the story is kept for its reader.
      if (who.guest) guests.noteLine(who.guest.wallet, { n, who: who.name, line });
      if (to.guest && to !== who) guests.noteLine(to.guest.wallet, { n, who: who.name, line });
    }
    // On the lane: the block the line's answer is in (its `session` is then a conversation).
    const answerSlot = LANE ? r.slots[1] : undefined;
    // A reader's character's line carries how many lines it has said, so a page that sees the
    // event twice (a reconnect) still counts right.
    emit({ type: "end", n, who: who.id, name, line, tokens: kept, stepTxs: steps, slots, answerSlot, ms: r.ms, session: sessionOf(), prompt: question, promptTx, ask, guest: guest && { ...guest, said: guests.saidOf(guest.wallet) } });
    keep({ type: "line", n, chapter, opens: starts || undefined, who: who.id, name, kind, question, line, raw: story.text(r.tokens.slice(0, kept)), seed, dropped: dropped.length ? dropped : undefined, tokens: kept, stepTxs: steps, slots, answerSlot, promptTx, session: sessionOf(), ms: r.ms, ask, guest });
    recentTurns.unshift({ n, who: who.id, name: who.name, line, tokens: kept, stepTxs: steps, slots, answerSlot, session: sessionOf(), promptTx, ask });
    if (recentTurns.length > 12) recentTurns.pop();
    console.error(`${String(n).padStart(4)} ${who.handle.padEnd(6)} ${narrate ? line : `"${line}"`}   (${LANE ? `on the lane, block ${r.slots[1]}` : `${steps} Steps`}, ${(r.ms / 1000).toFixed(1)} s)`);
    growLikes(n);
    if (narrate) lastNarration = line;
    const after = await story.read();
    const used = after.tokens.length;
    if (process.env.STORY_DEBUG) console.error(`---- the story the model reads (${used} tokens):\n${story.text(after.tokens)}\n----`);
    if (chapterTurn >= CHAPTER_TURNS || used > info.max_seq - CHAT_ROOM || (narrate && !starts && /happily ever after|\bthe end\b/i.test(line))) newChapter();
    if (lines.length > 400) lines.splice(0, lines.length - 200);
    for (const c of [...voices, ...guestVoices.values()]) if (c.lines.length > 50) c.lines.splice(0, c.lines.length - 50);
    if (!KEEP_CHAIN && turnsOnChain >= SEASON_TURNS) await rotate("scheduled fresh chain");
    next = n + 1;
    saveState(snapshot());
    if (PAUSE_MS) await sleep(PAUSE_MS);
    timed();
  }
  if (RECORD) {
    const out = path.resolve(REPO, RECORD);
    fs.writeFileSync(out, JSON.stringify({ recorded: new Date().toISOString(), events: recorded }));
    console.error(`recorded ${recorded.length} events to ${out}`);
  }
  enc.close();
  chain.node.stop();
  process.exit(0);
}

(CHAT ? runChat : main)().catch((e) => {
  console.error(e);
  process.exit(1);
});
