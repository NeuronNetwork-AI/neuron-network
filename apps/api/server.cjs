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
const os = require("os");
const path = require("path");
const { Keypair, SystemProgram, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { startLocalNode, Llm, CHAIN, REPO, chatInfo, chatInfoLater, Encoder, ChatModel, StorySession, pq } = require("../../packages/model-client/index.cjs");
const { allowance, guarded, stopTaking } = require("./http/index.ts");
const { AppendLog, eachEntry } = require("./append-log/index.ts");
const { openFeed, openState, openStory, hostOf, loadCast } = require("./story/index.ts");
const { createApi } = require("./contract/index.ts");
const { everyFeature } = require("./web/index.ts");
const { openPicks } = require("./picks/index.ts");
const { openProfiles } = require("./profile/index.ts");
const { openRooms, readerModels } = require("./chat/index.ts");
const { openGate, HolderError } = require("./wallet-gate/index.ts");
const { LaneSession } = require("../../packages/lane-client/lane.cjs");
const { openExplorer } = require("./explorer/index.ts");
const { openModelList, laneModelsAt, readRules, fundAuthority, sendNotice, NOTICE_METHODS } = require("./models/index.ts");
const { openReports, Lending, LastAsked } = require("./operators/index.ts");
const { readSettings } = require("./settings/index.ts");

const settings = readSettings();
const { model: MODEL, web, story: told, chain: chainSettings, features: FEATURES, files: FILES, lending: LENDING } = settings;
const { lane: LANE_RULES, settlement: SETTLEMENT, keep: KEEP_CHAIN } = chainSettings;
const LANE = LANE_RULES !== null;
const TX_HISTORY_SLOTS = 5000;
const LANE_CHANCES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CAST_FILE = loadCast();

const feed = openFeed({ recording: told.record !== null });
const { emit } = feed;
const laneDataDir = path.join(chainSettings.work, "data");
const laneAsked = LANE_RULES && LANE_RULES.outside ? new LastAsked(path.join(laneDataDir, "asked.json")) : null;
const Session = LANE ? LaneSession : StorySession;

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

/** A rollup chain with the model placed in its first block, already locked: a fresh one, or
 *  with KEEP_CHAIN the one in TERMINAL_WORK, carrying on. */
async function bootChatChain(info) {
  const { work, storage, postQuantumKeys } = chainSettings;
  const outside = LANE_RULES && LANE_RULES.outside;
  const node = await startLocalNode({
    work,
    programSo: path.join(CHAIN, "target/deploy/neuron_llm_rollup.so"),
    corsOrigins: ["http://localhost:4173", "http://127.0.0.1:4173"],
    txHistorySlots: TX_HISTORY_SLOTS,
    blockTimeMs: 50,
    models: [{ path: info.blob }],
    keep: KEEP_CHAIN,
    storage,
    settlement: SETTLEMENT && { solana_rpc_url: "${SETTLEMENT_RPC_URL}", chain_id: SETTLEMENT.chainId, sequencer_keypair: sequencerKeyFile(SETTLEMENT.key), every_blocks: SETTLEMENT.everyBlocks },
    postQuantumKeys,
    lane: LANE_RULES && { ...LANE_RULES, outside: undefined, operators: outside && { ...outside, keepPayer: true } },
  });
  // On the lane a turn waits on one transaction, so its landing is looked for often.
  const llm = new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024, ...(LANE ? { pollMs: 25 } : {}) });
  const keys = await bootKeys(node, llm, work, [...CAST_FILE.characters.map((c) => c.id), CAST_FILE.narrator.id]);
  const chatsLlm = LANE && FEATURES.readerTerminal ? await bootChatsKey(node, llm, work, keys) : llm;
  if (LANE) await bootLane(node, llm);
  return { node, llm, chatsLlm, keys, model: await ChatModel.at(info, node.program, node.models[0]) };
}

function sequencerKeyFile(key) {
  if (key.file) return key.file;
  const file = path.join(os.tmpdir(), "neuron-sequencer.json");
  fs.writeFileSync(file, key.text, { mode: 0o600 });
  return file;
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
  const { authority: LANE_AUTHORITY, maxPositions: LANE_MAX_POSITIONS, outside } = LANE_RULES;
  const rules = await readRules(node.connection);
  if (!rules) return;
  const key = rules.authority ? rules.authority.toBase58() : null;
  console.error(`model lane: since block ${node.laneFrom}; a block's answers hold up to ${rules.maxPositions} words; ${key ? `${key} can add models` : "no key can add models"}`);
  if (LANE_AUTHORITY && LANE_AUTHORITY !== key) console.error(`LANE_AUTHORITY (${LANE_AUTHORITY}) does nothing: this chain's lane has its rules already`);
  if (LANE_MAX_POSITIONS && LANE_MAX_POSITIONS !== rules.maxPositions) console.error(`LANE_MAX_POSITIONS (${LANE_MAX_POSITIONS}) does nothing: this chain's lane has its rules already`);
  if (outside) console.error(`model lane: operators' machines write answers under ${outside.keys.join(", ") || "no key yet"}${outside.inviteKey ? `, and ${outside.inviteKey} changes the list` : ""}; this node ${outside.writeHere ? "writes beside them" : "writes none itself"}`);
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

function storyModel() {
  try {
    return chatInfo(MODEL);
  } catch (e) {
    const steps = [...(MODEL === "smollm2-360m-instruct" ? ["NEURON_FETCH_SMOLLM2=1 npm run model:fetch"] : []), `npm run model -- convert --hf ${MODEL} --ctx 2048`];
    throw new Error(`The story's model can't be read. ${e.message}\nIf it isn't here yet, get it once with:\n  ${steps.join("\n  ")}`);
  }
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
    if (chain && chain.node.isRunning()) {
      chain.node.stop();
      await Promise.race([chain.node.done, sleep(25_000)]);
      console.error(chain.node.isRunning() ? "the node didn't stop in time" : "the node stopped");
    }
    setTimeout(() => process.exit(143), 300);
  });
  const info = storyModel();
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
    seed: told.seed,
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
        nodeUrl: () => chain.node.url,
      });
    } catch (e) {
      console.error(`operators' reports aren't taken: ${FILES.operators}: ${e.message}`);
    }
  }
  await story.carryOn({ picks, profiles });
  const rpcInfo = () => {
    const told = story.info();
    return {
      chain: told.chain,
      // What registering this chain on Solana needs (neuron-node init-settlement).
      genesis: { blockhash: chain.node.genesis.genesis_blockhash, stateRoot: chain.node.genesis.genesis_state_root, time: chain.node.genesis.genesis_time },
      settlement: SETTLEMENT ? { chainId: SETTLEMENT.chainId, everyBlocks: SETTLEMENT.everyBlocks } : null,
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
  // shorter context than the story's (apps/api/chat LIMITS.maxSeq), and follow it when it restarts.
  let chats = null;
  let modelsApi = null;
  let lendingApi = null;
  let gate = null;
  if (FEATURES.readerTerminal) {
    const list = readerModels({ file: FILES.chatModels, model: MODEL, name: info.name });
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
      sessionsFile: FILES.readerSessions,
      nodeCopy: (address) => path.join(laneDataDir, "models", `${address}.nllm`),
      liveAddresses: LANE ? async () => new Set((await laneModelsAt(chain.node.url)).map((m) => m.model)) : null,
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
      const tell = () => lendingApi.push(chain.node.url).catch((e) => console.error(`lending: ${e.message}`));
      setInterval(tell, LENDING.everyMs).unref();
      tell();
      console.error(`lending: ${LENDING.key.publicKey.toBase58()} tells the node every ${LENDING.everyMs / 1000} seconds which linked wallets pass the gate`);
    }
    const offered = LANE ? list : list.filter((e) => !e.address);
    modelsApi = openModelList({ offered, addressOf: (e) => addressOf(e).toBase58(), nodeUrl: () => chain.node.url, lane: LANE, filesDir: path.join(laneDataDir, "models") });
    chats = await readers.start({ passes, gated });
  }
  const status = () => {
    const told = story.info();
    return { status: "ok", run: feed.run, turn: told.turn, chain: told.chain, turnsOnChain: told.turnsOnChain, kept: KEEP_CHAIN, clients: feed.clients.size, asksWaiting: told.asks ? told.asks.waiting : null, guestsWaiting: profiles ? profiles.guests.waiting() : null, readerTerminal: chats ? chats.info() : null, holders: gate ? gate.status() : null, uptimeSeconds: Math.round((Date.now() - feed.started) / 1000) };
  };

  const hello = () => story.hello();
  if (told.record) emit(hello());
  else feedServer = serveFeed(hello, status, { url: () => chain.node.url, node: () => chain.node, info: rpcInfo }, { asks: story.asks, picks, profiles, chats, reports, models: modelsApi, lending: lendingApi });
  const where = told.record ? `recording to ${told.record}` : `http://${web.host}:${web.port}/feed`;
  const keeping = KEEP_CHAIN ? `; one chain, kept in ${chainSettings.workNamed}${SETTLEMENT ? `, checkpointed to Solana every ${SETTLEMENT.everyBlocks} blocks` : ""}` : Number.isFinite(told.seasonTurns) ? `; fresh chain every ${told.seasonTurns} turns` : "";
  console.error(`${info.name} (${info.fingerprint.slice(0, 16)}…) at genesis on ${chain.node.url}; feed ${where}${told.pauseMs ? `; ${told.pauseMs} ms between turns` : ""}${keeping}`);

  await story.run();
  if (told.record) {
    const out = path.resolve(REPO, told.record);
    fs.writeFileSync(out, JSON.stringify({ recorded: new Date().toISOString(), events: feed.recorded }));
    console.error(`recorded ${feed.recorded.length} events to ${out}`);
  }
  enc.close();
  chain.node.stop();
  process.exit(0);
}

if (require.main === module) {
  runChat().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { serveFeed, moveToChain };
