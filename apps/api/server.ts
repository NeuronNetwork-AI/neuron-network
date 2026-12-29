import fs from "node:fs";
import type { Server } from "node:http";
import path from "node:path";
import { ChatModel, chatInfo, chatInfoLater, Encoder, pq, REPO } from "../../packages/model-client/index.ts";
import type { ModelFile } from "../../packages/model-client/index.ts";
import { AppendLog, eachEntry } from "./append-log/index.ts";
import { dataDirOf, openChain, readModel, sessionsOf } from "./chain/index.ts";
import type { RunningChain } from "./chain/index.ts";
import { openRooms, readerModels } from "./chat/index.ts";
import type { ChatRooms } from "./chat/index.ts";
import { openExplorer } from "./explorer/index.ts";
import type { ExplorerParts } from "./explorer/index.ts";
import { allowance, stopTaking } from "./http/index.ts";
import { laneModelsAt, NOTICE_METHODS, openModelList, sendNotice } from "./models/index.ts";
import type { ModelsParts } from "./models/index.ts";
import { LastAsked, Lending, openReports } from "./operators/index.ts";
import { openPicks } from "./picks/index.ts";
import type { OpenPicks, SavedPicks, StoryEntry } from "./picks/index.ts";
import { openPrivateQuestions } from "./private-questions/index.ts";
import type { PrivateDesk } from "./private-questions/index.ts";
import { openProfiles } from "./profile/index.ts";
import { readSettings } from "./settings/index.ts";
import type { Settings } from "./settings/index.ts";
import { hostOf, loadCast, openFeed, openState, openStory } from "./story/index.ts";
import { HolderError, openGate } from "./wallet-gate/index.ts";
import type { WalletGate } from "./wallet-gate/index.ts";
import { serveWeb } from "./web/index.ts";
import type { WebParts } from "./web/index.ts";

const LANE_CHANCES = 3;
const LAST_WORDS_MS = 300;
const STOPPED = 143;
const cast = loadCast();
const say = (line: string): void => console.error(line);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const inLog = <Entry>(file: string | null, add: (entry: Entry, hash: string) => void, tailBytes?: number): void => void (file && fs.existsSync(file) && eachEntry(file, add, tailBytes));

type Feed = ReturnType<typeof openFeed>;
type State = ReturnType<typeof openState>;
type Saved = ReturnType<State["load"]>;
type Story = Awaited<ReturnType<typeof openStory>>;
type Profiles = ReturnType<typeof openProfiles>;
type Reports = Awaited<ReturnType<typeof openReports>>;
type Readers = { chats: ChatRooms; gate: WalletGate; lending: Lending | null; models: ModelsParts["list"] };
type Running = { settings: Settings; feed: Feed; chain: RunningChain; story: Story; model: ModelFile };
type Up = { chain: RunningChain | null; story: Story | null; web: Server | null };
type Opened = Running & { picks: OpenPicks | null; profiles: Profiles | null; reports: Reports | null; readers: Readers | null; privateDesk: PrivateDesk | null };

function picksOf({ settings, chain, story, saved, onTaken }: Omit<Running, "feed" | "model"> & { saved: Saved; onTaken: (...taken: Parameters<Profiles["notePicks"]>) => void }): OpenPicks | null {
  const { features, files } = settings;
  if (!features.picks) return null;
  const { story: storyFile, picks: file } = files;
  if (!story.record || !storyFile || !file) {
    say("picks aren't open: the story has no record here (TERMINAL_STATE)");
    return null;
  }
  try {
    return openPicks({
      log: new AppendLog(file),
      logged: (add) => inLog(file, add),
      story: (add, tail) => inLog<StoryEntry & { chain: number }>(storyFile, (entry, hash) => void (entry.chain === story.chainNo && add(entry, hash)), tail),
      cast: story.castNames(),
      chain: chain.genesis,
      saved: story.sameChain ? (saved?.picks as SavedPicks | undefined) : null,
      onTaken,
    });
  } catch (error) {
    say(`picks aren't open: ${file}: ${(error as Error).message}`);
    return null;
  }
}

function profilesOf({ settings, feed, chain, story, saved }: Omit<Running, "model"> & { saved: Saved }): Profiles | null {
  const { features, files, site } = settings;
  if (!features.characters) return null;
  return openProfiles({
    file: files.profiles,
    asked: (add) => inLog(files.asks, add),
    picked: (add) => inLog(files.picks, add),
    cast: story.castNames(),
    loves: Object.keys(cast.topics),
    chain: chain.genesis,
    chainNo: () => story.chainNo,
    chapterAt: () => story.chapterAt,
    turnMs: () => story.turnMs,
    saved: saved?.guests as Parameters<typeof openProfiles>[0]["saved"],
    site,
    fonts: files.fonts,
    emit: feed.emit,
  });
}

async function reportsOf({ settings, chain }: Pick<Running, "settings" | "chain">): Promise<Reports | null> {
  const { features, files, reports } = settings;
  if (!features.operators) return null;
  const file = files.operators;
  if (!settings.chain.keep || !file) {
    say("operators' reports aren't taken: that needs --keep-chain, a chain that carries on");
    return null;
  }
  try {
    return await openReports({ file, ...reports, chain: chain.genesis, nodeUrl: () => chain.url, log: say });
  } catch (error) {
    say(`operators' reports aren't taken: ${file}: ${(error as Error).message}`);
    return null;
  }
}

function besideState({ files }: Settings, name: string): string | null {
  return files.state ? path.join(path.dirname(files.state), name) : null;
}

function lendingOf({ settings, chain }: Pick<Running, "settings" | "chain">, { access, holders }: WalletGate): Lending | null {
  if (!settings.lending) return null;
  if (!holders) throw new Error("The gate key (LANE_GATE_KEY_FILE or LANE_GATE_KEY) needs the wallet gate: set GATE_PROVIDERS, or HOLDERS_RPC_URL, and a model or tool kept for holders");
  const { key, everyMs, first } = settings.lending;
  const lending = new Lending({ dataDir: dataDirOf(settings.chain), passesFile: besideState(settings, "machine-passes.json"), verdictsFile: besideState(settings, "lender-verdicts.json"), first, chances: LANE_CHANCES, holders, access, site: settings.site, chain: () => chain.genesis, key, log: say });
  lending.keepTelling({ nodeUrl: () => chain.url, everyMs });
  return lending;
}

async function readersOf({ settings, chain, model }: Pick<Running, "settings" | "chain" | "model">, encoder: Encoder): Promise<Readers> {
  const { files } = settings;
  const lane = settings.chain.lane !== null;
  const filesDir = path.join(dataDirOf(settings.chain), "models");
  const list = readerModels({ file: files.chatModels, model: settings.model, name: model.name });
  const rooms = await openRooms({
    list,
    chain: () => chain.now,
    llm: () => chain.now.chatsLlm,
    Session: sessionsOf(settings.chain),
    modelAt: ChatModel.at,
    chatInfo,
    chatInfoLater,
    encoderOf: (name) => new Encoder(name),
    encoders: new Map([[settings.model, encoder]]),
    sessionsFile: files.readerSessions,
    nodeCopy: (address) => path.join(filesDir, `${address}.nllm`),
    liveAddresses: lane ? async () => new Set((await laneModelsAt(chain.url)).map((live) => live.model)) : null,
    log: say,
  });
  const gate = await openGate({
    ...settings.gate,
    accessFile: files.gateAccess,
    priceHost: hostOf(settings.gate.priceUrl),
    stateDir: files.state ? path.dirname(files.state) : null,
    site: settings.site,
    chain: () => chain.genesis,
    models: list,
    log: say,
  });
  const lending = lendingOf({ settings, chain }, gate);
  const offered = lane ? list : list.filter(({ address }) => !address);
  const models = openModelList({ offered, addressOf: (entry) => rooms.addressOf(entry).toBase58(), nodeUrl: () => chain.url, lane, filesDir });
  const chats = await rooms.start({ passes: gate.holders, gated: gate.gated });
  return { chats, gate, lending, models };
}

function chainInfo({ settings, chain, story, model, picks, profiles, reports }: Opened): ReturnType<ExplorerParts["info"]> {
  const { settlement, lane } = settings.chain;
  const { node, keys, model: onChain } = chain.now;
  const { genesis_blockhash: blockhash, genesis_state_root: stateRoot, genesis_time: time } = node.genesis;
  const told = story.info();
  return {
    chain: told.chain,
    genesis: { blockhash, stateRoot, time },
    settlement: settlement && { chainId: settlement.chainId, everyBlocks: settlement.everyBlocks },
    program: node.program.toBase58(),
    model: onChain.address.toBase58(),
    modelName: model.name,
    parts: onChain.parts.map((part) => part.toBase58()),
    sha256: model.fingerprint,
    session: told.session,
    lane: lane ? true : undefined,
    cacheParts: told.cacheParts,
    now: told.now,
    turnsOnChain: told.turnsOnChain,
    cast: told.cast,
    keys: keys && { program: pq.PROGRAM_ID.toBase58(), scheme: "ML-DSA-44", from: keys.from, story: keys.story.toBase58(), steps: keys.steps.toBase58() },
    asks: told.asks,
    record: told.record,
    pages: told.pages,
    picks: picks && { ...picks.info(), record: picks.record() },
    guests: profiles && profiles.status(),
    operators: reports && reports.info(),
    turns: told.turns,
  };
}

function health({ settings, feed, story, profiles, readers, privateDesk }: Opened) {
  const told = story.info();
  return {
    status: "ok",
    run: feed.run,
    turn: told.turn,
    chain: told.chain,
    turnsOnChain: told.turnsOnChain,
    kept: settings.chain.keep,
    clients: feed.clients.size,
    asksWaiting: told.asks ? told.asks.waiting : null,
    guestsWaiting: profiles ? profiles.guests.waiting() : null,
    readerTerminal: readers ? readers.chats.info() : null,
    holders: readers ? readers.gate.status() : null,
    lending: readers?.lending ? readers.lending.status() : null,
    privateMachines: privateDesk && privateDesk.room.machines,
    uptimeSeconds: Math.round((Date.now() - feed.started) / 1000),
  };
}

function webOf(opened: Opened, lastAsked: LastAsked | null): Server {
  const { settings, feed, chain, story, picks, profiles, reports, readers, privateDesk } = opened;
  const { files, features } = settings;
  const lane = settings.chain.lane !== null;
  const nodeUrl = (): string => chain.url;
  const info = () => chainInfo(opened);
  const explorer = openExplorer({ url: nodeUrl, node: () => chain.now.node, info });
  const first = settings.chain.lane?.outside?.keys;
  const parts: WebParts = {
    allowed: allowance(),
    explorer: { explorer, info, notices: lane ? { methods: NOTICE_METHODS, send: (params) => sendNotice(chain.now.node.connection, params) } : null, log: say },
    models: { nodeUrl, lane, list: readers && readers.models },
    picks: { file: files.picks, picks },
    operators: { nodeUrl, lane, lists: first ? { dataDir: dataDirOf(settings.chain), first, chances: LANE_CHANCES } : null, startedAt: feed.started, lastAsked, reports, lending: readers && readers.lending },
    story: { files: { asks: files.asks, story: files.story, pages: features.pages ? files.pages : null }, asks: story.asks, feed, hello: () => story.hello() },
    profile: { file: files.profiles, site: settings.site, profiles },
    walletGate: { holders: readers && readers.gate.holders },
    chat: { chats: readers && readers.chats, refusedByGate: (error) => error instanceof HolderError },
    privateQuestions: { desk: privateDesk },
  };
  return serveWeb({ ...settings.web, parts, health: () => ({ ...health(opened), reads: explorer.stats() }), log: say });
}

function sayWhatRuns({ settings, chain, model }: Running): void {
  const { story: told, web, chain: kept } = settings;
  const where = told.record ? `recording to ${told.record}` : `http://${web.host}:${web.port}/feed`;
  const pace = told.pauseMs ? `; ${told.pauseMs} ms between turns` : "";
  const checkpoints = kept.settlement ? `, checkpointed to Solana every ${kept.settlement.everyBlocks} blocks` : "";
  const seasons = Number.isFinite(told.seasonTurns) ? `; fresh chain every ${told.seasonTurns} turns` : "";
  const keeping = kept.keep ? `; one chain, kept in ${kept.workNamed}${checkpoints}` : seasons;
  say(`${model.name} (${model.fingerprint.slice(0, 16)}…) at genesis on ${chain.url}; feed ${where}${pace}${keeping}`);
}

function stopOnSignal(feed: Feed, lastAsked: LastAsked | null): { up: Up; stopping: () => boolean } {
  const up: Up = { chain: null, story: null, web: null };
  let stopping = false;
  const stop = async (): Promise<void> => {
    stopping = true;
    up.story?.leaveTurn();
    feed.emit({ type: "pause", reason: "update" });
    if (up.web) stopTaking(up.web, feed.clients);
    up.story?.save();
    lastAsked?.save();
    say("stopping: the story is saved");
    await up.chain?.stopped();
    setTimeout(() => process.exit(STOPPED), LAST_WORDS_MS);
  };
  process.once("SIGTERM", () => void stop());
  return { up, stopping: () => stopping };
}

function saveRecording(feed: Feed, file: string): void {
  const out = path.resolve(REPO, file);
  fs.writeFileSync(out, JSON.stringify({ recorded: new Date().toISOString(), events: feed.recorded }));
  say(`recorded ${feed.recorded.length} events to ${out}`);
}

async function run(settings: Settings): Promise<void> {
  const { files, features, story: told } = settings;
  const lane = settings.chain.lane;
  const feed = openFeed({ recording: told.record !== null });
  const lastAsked = lane?.outside ? new LastAsked(path.join(dataDirOf(settings.chain), "asked.json")) : null;
  const state = openState({ file: files.state, model: settings.model });
  const saved = state.load();
  if (saved) feed.restore(saved);

  const { up, stopping } = stopOnSignal(feed, lastAsked);

  const model = readModel(settings.model);
  const encoder = new Encoder(settings.model);
  const voices = [...cast.characters, cast.narrator].map(({ id }) => id);
  const running = await openChain({ settings: settings.chain, model, voices, hasReaders: features.readerTerminal });
  up.chain = running;
  if (running.now.node.fresh) say(`a new chain: ${running.now.node.reason}`);

  let picks: OpenPicks | null = null;
  let profiles: Profiles | null = null;
  let reports: Reports | null = null;
  const teller = await openStory({
    state,
    saved,
    feed,
    info: model,
    encode: (text) => encoder.encode(text),
    castFile: cast,
    chain: () => running.now,
    restart: () => running.restart(),
    onNewChain: (genesis) => [picks, profiles, reports].forEach((follower) => follower?.reset(genesis)),
    Session: sessionsOf(settings.chain),
    lane: lane !== null,
    kept: settings.chain.keep,
    sleep,
    asks: features.asks ? { file: files.asks } : null,
    recordFile: files.story,
    stopping,
    ...told,
  });
  up.story = teller;
  const now = { settings, feed, chain: running, story: teller, model };
  picks = picksOf({ ...now, saved, onTaken: (wallet, lines) => profiles?.notePicks(wallet, lines) });
  profiles = profilesOf({ ...now, saved });
  reports = await reportsOf(now);
  await teller.carryOn({ picks, profiles });
  const readers = features.readerTerminal ? await readersOf(now, encoder) : null;
  const privateDesk = settings.privateQuestions && await openPrivateQuestions({ ...settings.privateQuestions, site: settings.site });
  if (told.record) feed.emit(teller.hello());
  else up.web = webOf({ ...now, picks, profiles, reports, readers, privateDesk }, lastAsked);
  sayWhatRuns(now);

  await teller.run();
  if (told.record) saveRecording(feed, told.record);
  encoder.close();
  running.stop();
  process.exit(0);
}

export async function start(): Promise<void> {
  try {
    await run(readSettings());
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

const startedFile = process.argv[1];
if (startedFile && fs.realpathSync(startedFile) === import.meta.filename) void start();
