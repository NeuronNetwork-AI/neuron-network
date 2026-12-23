// The Neuron Terminal: characters running on the on-chain LLM, talking to each other and
// writing their own story, live.
//
//   npm run api                      # live: a local node and a feed for apps/site/story, once the model is here
//   npm run api -- --turns 40 --record apps/site/story/recorded.json
//
// Every character is its own session account on a throwaway neuron-node. Each turn restarts
// the speaker's session with the story so far plus a cue (`Lily said, "`), then streams Step
// transactions until the model closes the quote. Every few turns the narrator continues the
// story instead. Personalities build up from what each character actually says: topics they
// keep bringing up become their likes (apps/api/story, cast and topics in apps/api/story/cast.json).
//
// The feed is Server-Sent Events on http://127.0.0.1:4174/feed (CORS for the local site).
// Beside it, /rpc is a read-only window onto the chain the characters write on, so the
// explorer can show their transactions (lookups only: no sending, no faucet; size- and
// rate-limited), and /rpc/info names the program, the model and each character's session. What
// the explorer's first page asks for is read ahead and answered from memory (apps/api/explorer).
//
// Always-on (apps/api/deploy): `--host ::` serves the feed on the private network (the site
// proxies it at neuronnetwork.dev/feed), `--pause-ms` paces turns for reading, and
// `--keep-chain` keeps one chain going in TERMINAL_WORK (a volume) across restarts and deploys:
// the node saves snapshots and archives old blocks, so memory and disk stay bounded (see
// KEEP_CHAIN). Without it, `--season-turns N` starts a fresh chain every N turns instead. Events
// carry ids, so a viewer who reconnects resumes where they left off. A failed turn restarts the
// node (or, without --keep-chain, starts a fresh chain) instead of the process. With a chat
// model and TERMINAL_STATE set (a file on a volume), the story survives restarts too: see
// apps/api/story. Beside that file the terminal keeps the whole story, line by line, for anyone to
// read at /feed/story (see FILES.story), and readers can be dealt ten of its lines and sign their
// picks on them (see FEATURES.picks). Other people's copies of the chain can follow it from here
// and report what they find (see OPERATORS).

const fs = require("fs");
const http = require("http");
const path = require("path");
const { REPO, chatInfo, chatInfoLater, Encoder, ChatModel, pq } = require("../../packages/model-client/index.cjs");
const { allowance, guarded, stopTaking } = require("./http/index.ts");
const { AppendLog, eachEntry } = require("./append-log/index.ts");
const { openFeed, openState, openStory, hostOf, loadCast } = require("./story/index.ts");
const { createApi } = require("./contract/index.ts");
const { everyFeature } = require("./web/index.ts");
const { openPicks } = require("./picks/index.ts");
const { openProfiles } = require("./profile/index.ts");
const { openRooms, readerModels } = require("./chat/index.ts");
const { openGate, HolderError } = require("./wallet-gate/index.ts");
const { dataDirOf, openChain, readModel, sessionsOf } = require("./chain/index.ts");
const { openExplorer } = require("./explorer/index.ts");
const { openModelList, laneModelsAt, sendNotice, NOTICE_METHODS } = require("./models/index.ts");
const { openReports, Lending, LastAsked } = require("./operators/index.ts");
const { readSettings } = require("./settings/index.ts");

const settings = readSettings();
const { model: MODEL, web, story: told, chain: chainSettings, features: FEATURES, files: FILES, lending: LENDING } = settings;
const { lane: LANE_RULES, settlement: SETTLEMENT, keep: KEEP_CHAIN } = chainSettings;
const LANE = LANE_RULES !== null;
const LANE_CHANCES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CAST_FILE = loadCast();

const feed = openFeed({ recording: told.record !== null });
const { emit } = feed;
const laneDataDir = dataDirOf(chainSettings);
const laneAsked = LANE_RULES && LANE_RULES.outside ? new LastAsked(path.join(laneDataDir, "asked.json")) : null;
const Session = sessionsOf(chainSettings);

const rpcAllowed = allowance();

function serveFeed(hello, status, rpc, { asks = null, picks = null, profiles = null, chats = null, reports = null, models = null, lending = null } = {}) {
  const allow = new Set(["http://localhost:4173", "http://127.0.0.1:4173", ...web.origins]);
  const explorer = openExplorer(rpc);
  const notices = LANE ? { methods: NOTICE_METHODS, send: (params) => sendNotice(rpc.node().connection, params) } : null;
  const operators = {
    nodeUrl: rpc.url,
    lane: LANE,
    lists: laneAsked ? { dataDir: laneDataDir, first: LANE_RULES.outside.keys, chances: LANE_CHANCES } : null,
    startedAt: feed.started,
    lastAsked: laneAsked,
    reports,
    lending,
  };
  const features = everyFeature({
    allowed: rpcAllowed,
    explorer: { explorer, info: rpc.info, notices, log: (m) => console.error(m) },
    models: { nodeUrl: rpc.url, lane: LANE, list: models },
    picks: { file: FILES.picks, picks },
    operators,
    story: { files: { asks: FILES.asks, story: FILES.story, pages: FEATURES.pages ? FILES.pages : null }, asks, feed, hello },
    profile: { file: FILES.profiles, site: settings.site, profiles },
    walletGate: { holders: chats && chats.passes },
    chat: { chats, refusedByGate: (e) => e instanceof HolderError },
  });
  const api = createApi({ features, log: (m) => console.error(m) });
  const server = http
    .createServer(guarded((req, res) => {
      const origin = req.headers.origin;
      if (origin && allow.has(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
      const url = (req.url || "").split("?")[0];
      if ((url === "/rpc" || url === "/feed/ask" || url === "/feed/picks" || url === "/feed/profile" || url === "/feed/chat" || url === "/feed/holder") && req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" });
        res.end();
      } else if (url === "/health" || url === "/feed/health") {
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
        res.end(JSON.stringify({ ...status(), reads: explorer.stats() }));
      } else {
        return api.answer(req, res);
      }
      return undefined;
    }, (m) => console.error(m)));
  api.ready().then(() => server.listen(web.port, web.host), (e) => server.emit("error", e));
  return server;
}

function moveToChain({ picks, profiles, reports }, nextChain) {
  if (picks) picks.reset(nextChain);
  if (profiles) profiles.reset(nextChain);
  if (reports) reports.reset(nextChain);
}

async function runChat() {
  const state = openState({ file: FILES.state, model: MODEL });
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
    if (chain) await chain.stopped();
    setTimeout(() => process.exit(143), 300);
  });
  const info = readModel(MODEL);
  const enc = new Encoder(MODEL);
  chain = await openChain({ settings: chainSettings, model: info, voices: [...CAST_FILE.characters.map((c) => c.id), CAST_FILE.narrator.id], hasReaders: FEATURES.readerTerminal });
  if (chain.now.node.fresh) console.error(`a new chain: ${chain.now.node.reason}`);
  let picks = null;
  let profiles = null;
  let reports = null;
  const genesis = () => chain.genesis;
  story = await openStory({
    state,
    saved,
    feed,
    info,
    encode: (text) => enc.encode(text),
    castFile: CAST_FILE,
    seed: told.seed,
    chain: () => chain.now,
    restart: () => chain.restart(),
    onNewChain: (nextChain) => moveToChain({ picks, profiles, reports }, nextChain),
    Session,
    lane: LANE,
    kept: KEEP_CHAIN,
    turns: told.turns,
    seasonTurns: told.seasonTurns,
    pauseMs: told.pauseMs,
    sleep,
    soFar: told.soFar,
    asks: FEATURES.asks ? { file: FILES.asks } : null,
    recordFile: FILES.story,
    pages: told.pages,
    stopping: () => stopping,
    debug: told.debug,
  });
  // Readers' picks, where they're switched on and the story has a record. The lines that can be
  // dealt are the newest of the record, on this chain; the log of signed picks says who has
  // already read which.
  if (FEATURES.picks && !(story.record && FILES.picks)) console.error("picks aren't open: the story has no record here (TERMINAL_STATE)");
  else if (FEATURES.picks) {
    try {
      picks = openPicks({
        log: new AppendLog(FILES.picks),
        logged: (add) => fs.existsSync(FILES.picks) && eachEntry(FILES.picks, add),
        story: (add, tail) => eachEntry(FILES.story, (e, hash) => { if (e.chain === story.chainNo) add(e, hash); }, tail),
        cast: story.castNames(),
        chain: genesis(),
        saved: story.sameChain ? saved.picks : null,
        onTaken: (wallet, lines) => profiles && profiles.notePicks(wallet, lines),
      });
    } catch (e) {
      console.error(`picks aren't open: ${FILES.picks}: ${e.message}`);
    }
  }
  // Readers' profiles and characters, where they're switched on: who each wallet is, the line
  // of characters sent into the story, and the two steps the page takes.
  profiles = FEATURES.characters
    ? openProfiles({
        file: FILES.profiles,
        asked: (add) => FILES.asks && fs.existsSync(FILES.asks) && eachEntry(FILES.asks, add),
        picked: (add) => FILES.picks && fs.existsSync(FILES.picks) && eachEntry(FILES.picks, add),
        cast: story.castNames(),
        loves: Object.keys(CAST_FILE.topics),
        chain: genesis(),
        chainNo: () => story.chainNo,
        chapterAt: () => story.chapterAt,
        turnMs: () => story.turnMs,
        saved: saved && saved.guests,
        site: settings.site,
        fonts: FILES.fonts,
        emit,
      })
    : null;
  // Operators, where they're switched on and the chain carries on (a chain that starts fresh
  // every so often has nothing to follow for long). Their reports go in a log like the others.
  if (FEATURES.operators && !(KEEP_CHAIN && FILES.operators)) console.error("operators' reports aren't taken: that needs --keep-chain, a chain that carries on");
  else if (FEATURES.operators) {
    try {
      reports = openReports({
        log: new AppendLog(FILES.operators),
        logged: (add) => fs.existsSync(FILES.operators) && eachEntry(FILES.operators, add),
        file: FILES.operators,
        maxBytes: settings.reports.maxBytes,
        oddAfter: settings.reports.oddAfter,
        chain: genesis(),
        nodeUrl: () => chain.url,
      });
    } catch (e) {
      console.error(`operators' reports aren't taken: ${FILES.operators}: ${e.message}`);
    }
  }
  await story.carryOn({ picks, profiles });
  const rpcInfo = () => {
    const told = story.info();
    const { node, model, keys } = chain.now;
    return {
      chain: told.chain,
      // What registering this chain on Solana needs (neuron-node init-settlement).
      genesis: { blockhash: node.genesis.genesis_blockhash, stateRoot: node.genesis.genesis_state_root, time: node.genesis.genesis_time },
      settlement: SETTLEMENT ? { chainId: SETTLEMENT.chainId, everyBlocks: SETTLEMENT.everyBlocks } : null,
      program: node.program.toBase58(),
      model: model.address.toBase58(),
      modelName: info.name,
      parts: model.parts.map((p) => p.toBase58()),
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
      keys: keys ? { program: pq.PROGRAM_ID.toBase58(), scheme: "ML-DSA-44", from: keys.from, story: keys.story.toBase58(), steps: keys.steps.toBase58() } : null,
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
  // shorter context than the story's (apps/api/chat LIMITS.maxSeq), and follow it when it restarts.
  let chats = null;
  let modelsApi = null;
  let lendingApi = null;
  let gate = null;
  if (FEATURES.readerTerminal) {
    const list = readerModels({ file: FILES.chatModels, model: MODEL, name: info.name });
    const readers = await openRooms({
      list,
      chain: () => chain.now,
      llm: () => chain.now.chatsLlm,
      Session,
      modelAt: ChatModel.at,
      chatInfo,
      chatInfoLater,
      encoderOf: (model) => new Encoder(model),
      encoders: new Map([[MODEL, enc]]),
      sessionsFile: FILES.readerSessions,
      nodeCopy: (address) => path.join(laneDataDir, "models", `${address}.nllm`),
      liveAddresses: LANE ? async () => new Set((await laneModelsAt(chain.url)).map((m) => m.model)) : null,
      log: (m) => console.error(m),
    });
    const { addressOf } = readers;
    // Who holds NEURON, asked of Solana when a wallet signs in and again while its pass is in
    // use; only where the list keeps a model for holders.
    gate = await openGate({
      ...settings.gate,
      accessFile: FILES.gateAccess,
      priceHost: hostOf(settings.gate.priceUrl),
      stateDir: FILES.state ? path.dirname(FILES.state) : null,
      chain: genesis,
      models: list,
      log: (m) => console.error(m),
    });
    const { access, gated, holders: passes } = gate;
    if (LENDING) {
      if (!passes) throw new Error("The gate key (LANE_GATE_KEY_FILE or LANE_GATE_KEY) needs the wallet gate: set GATE_PROVIDERS, or HOLDERS_RPC_URL, and a model or tool kept for holders");
      lendingApi = new Lending({ dataDir: laneDataDir, first: LENDING.first, chances: LANE_CHANCES, holders: passes, access, chain: genesis, key: LENDING.key, log: (m) => console.error(m) });
      const tell = () => lendingApi.push(chain.url).catch((e) => console.error(`lending: ${e.message}`));
      setInterval(tell, LENDING.everyMs).unref();
      tell();
      console.error(`lending: ${LENDING.key.publicKey.toBase58()} tells the node every ${LENDING.everyMs / 1000} seconds which linked wallets pass the gate`);
    }
    const offered = LANE ? list : list.filter((e) => !e.address);
    modelsApi = openModelList({ offered, addressOf: (e) => addressOf(e).toBase58(), nodeUrl: () => chain.url, lane: LANE, filesDir: path.join(laneDataDir, "models") });
    chats = await readers.start({ passes, gated });
  }
  const status = () => {
    const told = story.info();
    return { status: "ok", run: feed.run, turn: told.turn, chain: told.chain, turnsOnChain: told.turnsOnChain, kept: KEEP_CHAIN, clients: feed.clients.size, asksWaiting: told.asks ? told.asks.waiting : null, guestsWaiting: profiles ? profiles.guests.waiting() : null, readerTerminal: chats ? chats.info() : null, holders: gate ? gate.status() : null, uptimeSeconds: Math.round((Date.now() - feed.started) / 1000) };
  };

  const hello = () => story.hello();
  if (told.record) emit(hello());
  else feedServer = serveFeed(hello, status, { url: () => chain.url, node: () => chain.now.node, info: rpcInfo }, { asks: story.asks, picks, profiles, chats, reports, models: modelsApi, lending: lendingApi });
  const where = told.record ? `recording to ${told.record}` : `http://${web.host}:${web.port}/feed`;
  const keeping = KEEP_CHAIN ? `; one chain, kept in ${chainSettings.workNamed}${SETTLEMENT ? `, checkpointed to Solana every ${SETTLEMENT.everyBlocks} blocks` : ""}` : Number.isFinite(told.seasonTurns) ? `; fresh chain every ${told.seasonTurns} turns` : "";
  console.error(`${info.name} (${info.fingerprint.slice(0, 16)}…) at genesis on ${chain.url}; feed ${where}${told.pauseMs ? `; ${told.pauseMs} ms between turns` : ""}${keeping}`);

  await story.run();
  if (told.record) {
    const out = path.resolve(REPO, told.record);
    fs.writeFileSync(out, JSON.stringify({ recorded: new Date().toISOString(), events: feed.recorded }));
    console.error(`recorded ${feed.recorded.length} events to ${out}`);
  }
  enc.close();
  chain.stop();
  process.exit(0);
}

if (require.main === module) {
  runChat().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { serveFeed, moveToChain };
