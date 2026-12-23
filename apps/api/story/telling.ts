import type { Keypair } from "@solana/web3.js";
import { AppendLog } from "../append-log/index.ts";
import { openAsks } from "./asks-log.ts";
import type { AsksInfo, OpenAsks } from "./asks-log.ts";
import type { Askable } from "./asks.ts";
import { chapterOpening, chatSystem, storyPersona, updateLikes } from "./characters.ts";
import type { CastFile, LineKind } from "./characters.ts";
import { CHAT_MAX_NEW, drawLine } from "./drawing.ts";
import type { Drawn } from "./drawing.ts";
import type { CastShown, HelloEvent, ModelShown } from "./events.ts";
import type { Feed } from "./feed.ts";
import type { Pages, PagesInfo } from "./pages.ts";
import { planTurn } from "./plan.ts";
import type { AskInTurn, Plan } from "./plan.ts";
import type { Chain, Guests, ModelInfo, Picks, Profiles, SessionMaker, StorySession } from "./ports.ts";
import { openPages } from "./posting.ts";
import type { PagesSettings } from "./posting.ts";
import type { SavedStory, State, ToldLine } from "./saved.ts";
import { reattach } from "./session.ts";
import { castVoices, guestVoices, restoreVoices, savedVoices, trimLines } from "./voices.ts";
import type { GuestVoices, StoryVoices, Voice } from "./voices.ts";

const CHAT_SAMPLING = { temp: 1.0, minP: 0.1, repeat: 1.25, repeatWindow: 64 };
const CHAPTER_TURNS = 16;
const CHAT_ROOM = 220;
const LIKES_EVERY = 6;
const MAX_FAILURES = 5;
const RECENT_TURNS = 12;
const LINES_MAX = 400;
const LINES_KEPT = 200;
const ECHO_LINES = 8;
const ECHO_NARRATIONS = 4;
const THE_END = /happily ever after|\bthe end\b/i;

type Log = (line: string) => void;
export type StoryGiven = {
  state: Pick<State, "save">;
  saved: SavedStory | null;
  feed: Feed;
  info: ModelInfo;
  encode: (text: string) => Promise<number[]>;
  castFile: CastFile;
  seed: number;
  chain: () => Chain;
  restart: () => Promise<void>;
  onNewChain: (genesis: string) => void;
  Session: SessionMaker;
  lane: boolean;
  kept: boolean;
  turns: number;
  seasonTurns: number;
  pauseMs: number;
  sleep: (ms: number) => Promise<unknown>;
  soFar: boolean;
  asks: { file: string | null } | null;
  recordFile: string | null;
  pages: PagesSettings | null;
  stopping: () => boolean;
  debug: boolean;
};
type Given = StoryGiven & { log: Log };
type System = { voices: StoryVoices; system: string; systemIds: number[] };
type Told = Drawn & { promptTx: string; slots: number[] };
type RecentTurn = { n: number; who: string; name: string; line: string; tokens: number; stepTxs: number; slots: number[]; answerSlot: number | undefined; session: string | null; promptTx: string; ask: AskInTurn | undefined };
export type TurnNow = { n: number; who: string; kind: LineKind };
export type StoryInfo = {
  turn: number;
  chain: number;
  turnsOnChain: number;
  session: string | null;
  cacheParts: string[];
  now: TurnNow | null;
  cast: { id: string; name: string; handle: string; session: string | null; signer: string | null; lines: number; linesOnChain: number }[];
  asks: AsksInfo | null;
  record: { bytes: number; head: string | null } | null;
  pages: PagesInfo | null;
  turns: RecentTurn[];
};

function openRecord(file: string | null, log: Log): AppendLog | null {
  if (!file) return null;
  try {
    return new AppendLog(file);
  } catch (error) {
    log(`no record of the story is being kept: ${file}: ${(error as Error).message}`);
    return null;
  }
}

function startPages(settings: PagesSettings | null, record: AppendLog | null, log: Log): Pages | null {
  if (!settings) return null;
  if (!record) {
    log("the story's pages aren't being posted: the story has no record here (TERMINAL_STATE)");
    return null;
  }
  try {
    return openPages({ ...settings, file: record.file, say: log });
  } catch (error) {
    log(`the story's pages aren't being posted: ${(error as Error).message}`);
    return null;
  }
}

const forever = (): Promise<never> => new Promise(() => {});

export class Story {
  readonly given: Given;
  readonly feed: Feed;
  readonly log: Log;
  readonly chain: () => Chain;
  readonly saved: SavedStory | null;
  readonly voices: StoryVoices;
  readonly system: string;
  readonly systemIds: number[];
  readonly sameChain: boolean;
  readonly seed: number;
  readonly asks: OpenAsks | null;
  readonly record: AppendLog | null;
  readonly pages: Pages | null;
  chainNo: number;
  turnsOnChain: number;
  session: StorySession | null = null;
  now: TurnNow | null = null;
  turnNow = 0;
  recentTurns: RecentTurn[] = [];
  lines: ToldLine[] = [];
  last: Voice | null = null;
  chapter = 1;
  chapterTurn = 0;
  chapterAt = new Date().toISOString();
  turnMs = 0;
  opening: string | null = null;
  sofar: string | null = null;
  lastNarration: string | null = null;
  failures = 0;
  narrations: number;
  next = 1;
  begun = false;
  picks: Picks | null = null;
  profiles: Profiles | null = null;
  guests: Guests | null = null;
  guestVoices: GuestVoices = guestVoices(() => null);

  constructor(given: Given, { voices, system, systemIds }: System) {
    const { feed, saved, chain, log } = given;
    this.given = given;
    this.feed = feed;
    this.log = log;
    this.chain = chain;
    this.saved = saved;
    this.voices = voices;
    this.system = system;
    this.systemIds = systemIds;
    const { fresh, genesis } = chain().node;
    this.sameChain = Boolean(saved && !fresh && saved.genesis === genesis.genesis_blockhash);
    this.chainNo = saved ? saved.chainNo + (this.sameChain ? 0 : 1) : 1;
    this.turnsOnChain = (this.sameChain && saved?.turnsOnChain) || 0;
    this.seed = saved ? saved.seed : given.seed;
    this.narrations = this.seed;
    this.asks = given.asks
      ? openAsks({ file: given.asks.file, cast: this.castNames(), chain: genesis.genesis_blockhash, saved: this.sameChain ? saved?.asks : null, onNoted: (entry) => this.profiles?.noteAsk(entry), emit: feed.emit, log })
      : null;
    this.record = openRecord(given.recordFile, log);
    this.pages = startPages(given.pages, this.record, log);
  }

  castNames(): Askable[] {
    return this.voices.all.map(({ id, name }) => ({ id, name }));
  }

  async carryOn({ picks, profiles }: { picks: Picks | null; profiles: Profiles | null }): Promise<void> {
    this.picks = picks;
    this.profiles = profiles;
    this.guests = profiles && profiles.guests;
    this.guestVoices = guestVoices((wallet) => this.guests?.staying(wallet));
    const address = this.sameChain && this.saved?.session;
    if (!address) return;
    this.session = await reattach(this.given.Session, this.chain(), address, this.systemIds);
    this.log(this.session ? `the story session ${address} carries on` : `the story session ${address} can't carry on: starting a new one`);
  }

  hello(): HelloEvent {
    return {
      type: "hello",
      run: this.feed.run,
      chain: this.chainNo,
      model: this.#modelInfo(),
      cast: this.#castInfo(),
      started: new Date(this.feed.started).toISOString(),
      asks: this.asks ? this.asks.info() : null,
      picks: this.picks ? this.picks.info() : null,
      guests: this.profiles ? this.profiles.info() : null,
      readers: this.guests ? this.guests.listing() : undefined,
    };
  }

  info(): StoryInfo {
    const session = this.#sessionAddress();
    return {
      turn: this.turnNow,
      chain: this.chainNo,
      turnsOnChain: this.turnsOnChain,
      session,
      cacheParts: (this.session?.kv ?? []).map((part) => part.toBase58()),
      now: this.now,
      cast: this.voices.all.map((voice) => ({ id: voice.id, name: voice.name, handle: voice.handle, session, signer: this.#signerOf(voice), lines: voice.spoken || 0, linesOnChain: voice.chainLines || 0 })),
      asks: this.asks ? this.asks.info() : null,
      record: this.record ? this.record.info() : null,
      pages: this.pages ? this.pages.info() : null,
      turns: this.recentTurns,
    };
  }

  save(): void {
    if (!this.begun) return;
    this.given.state.save({
      seed: this.seed,
      savedAt: new Date().toISOString(),
      ...this.feed.toJSON(),
      n: this.now ? this.now.n : this.next,
      chapter: this.chapter,
      sofar: this.sofar,
      lastNarration: this.lastNarration,
      narrations: this.narrations,
      chainNo: this.chainNo,
      genesis: this.chain().node.genesis.genesis_blockhash,
      session: this.#sessionAddress(),
      turnsOnChain: this.turnsOnChain,
      last: this.last ? this.last.id : null,
      voices: savedVoices(this.voices.all),
      lines: this.lines.slice(-LINES_KEPT),
      asks: this.asks?.toJSON(),
      picks: this.picks?.toJSON(),
      guests: this.guests?.toJSON(),
    });
  }

  leaveTurn(): void {
    if (this.now) this.feed.emit({ type: "skip", n: this.now.n, who: this.now.who });
  }

  async run(): Promise<void> {
    this.begun = true;
    this.#keepStart(this.saved ? this.saved.n : this.next);
    if (this.saved) this.#pickUp(this.saved);
    while (this.next <= this.given.turns) await this.#turn(this.next);
  }

  #sessionAddress(): string | null {
    return this.session ? this.session.session.toBase58() : null;
  }

  #signersOf({ id }: Voice): Keypair[] {
    const key = this.chain().keys?.voices[id];
    return key ? [key] : [];
  }

  #signerOf(voice: Voice): string | null {
    return this.#signersOf(voice)[0]?.publicKey.toBase58() ?? null;
  }

  #modelInfo(): ModelShown {
    const { info, kept } = this.given;
    const { model, node } = this.chain();
    return {
      name: info.name,
      sha256: info.fingerprint,
      bytes: info.blob_len,
      parts: model.parts.map((part) => part.toBase58()),
      program: node.program.toBase58(),
      modelAccount: model.address.toBase58(),
      rpc: node.url,
      genesis: true,
      shared: true,
      kept,
    };
  }

  #castInfo(): CastShown[] {
    const { cast, narrator } = this.voices;
    const shown = (voice: Voice, persona: string | null): CastShown => ({ id: voice.id, name: voice.name, handle: voice.handle, color: voice.color, persona, session: this.#sessionAddress(), signer: this.#signerOf(voice), lines: voice.spoken || 0, tokens: voice.tokens, traits: voice.likes });
    return [...cast.map((voice) => shown(voice, storyPersona(voice))), shown(narrator, null)];
  }

  #keep(entry: { type: string; [field: string]: unknown }): void {
    if (!this.record) return;
    const whole = { chain: this.chainNo, ...entry };
    if (this.record.add(whole)) this.picks?.addLine(whole, this.record.head);
  }

  #keepStart(turn: number): void {
    const { info } = this.given;
    const { node } = this.chain();
    this.#keep({ type: "start", genesis: node.genesis.genesis_blockhash, program: node.program.toBase58(), model: { name: info.name, sha256: info.fingerprint }, system: this.system, sampling: { ...CHAT_SAMPLING, maxNew: CHAT_MAX_NEW }, next: turn });
  }

  #pickUp(saved: SavedStory): void {
    restoreVoices(this.voices.all, saved.voices, { sameChain: this.sameChain });
    this.lines.push(...saved.lines);
    this.chapter = saved.chapter;
    this.sofar = saved.lastNarration || saved.sofar || null;
    this.narrations = saved.narrations;
    this.last = this.voices.all.find(({ id }) => id === saved.last) ?? null;
    this.next = saved.n;
    this.feed.emit({ type: "chain", chain: this.chainNo, reason: "update", kept: this.sameChain, model: this.#modelInfo(), cast: this.#castInfo() });
    this.#newChapter();
    this.log(`picked up the story at turn ${this.next}, chapter ${this.chapter} (saved ${saved.savedAt})`);
  }

  #newChapter(): void {
    if (this.lastNarration) this.sofar = this.lastNarration;
    this.lastNarration = null;
    this.chapter += 1;
    this.chapterTurn = 0;
    this.chapterAt = new Date().toISOString();
    this.opening = chapterOpening(this.given.castFile.openings, this.chapter, this.seed);
    const { chapter, opening } = this;
    this.feed.emit({ type: "chapter", chapter, opening });
    this.#keep({ type: "chapter", chapter, opening, sofar: this.#carried() || undefined });
  }

  #carried(): string | null {
    return this.given.soFar ? this.sofar : null;
  }

  #growLikes(n: number): void {
    if (n % LIKES_EVERY !== 0) return;
    const changed = updateLikes(this.voices.cast, this.given.castFile.topicOf);
    if (changed.length) this.feed.emit({ type: "cast", changed, cast: this.#castInfo() });
  }

  async #rotate(reason: string): Promise<void> {
    const { info, kept, restart, onNewChain, Session } = this.given;
    await restart();
    const { node } = this.chain();
    if (kept && !node.fresh) {
      const address = this.#sessionAddress();
      this.session = address ? await reattach(Session, this.chain(), address, this.systemIds) : null;
      this.log(`chain ${this.chainNo} restarted (${reason})`);
      if (this.session) this.#newChapter();
      return;
    }
    this.session = null;
    this.chainNo += 1;
    this.turnsOnChain = 0;
    this.asks?.reset(node.genesis.genesis_blockhash);
    onNewChain(node.genesis.genesis_blockhash);
    for (const voice of this.voices.all) voice.chainLines = 0;
    this.recentTurns.length = 0;
    this.#keepStart(this.turnNow);
    this.feed.emit({ type: "chain", chain: this.chainNo, reason, model: this.#modelInfo(), cast: this.#castInfo() });
    this.log(`chain ${this.chainNo} (${reason}): ${info.name} at genesis on ${node.url}`);
  }

  async #turn(n: number): Promise<void> {
    this.turnNow = n;
    const began = Date.now();
    const plan = this.#plan(n);
    this.guests?.announce();
    let told;
    try {
      told = await this.#write(plan);
    } catch (error) {
      return this.#recover(plan, error);
    }
    this.failures = 0;
    this.chapterTurn += 1;
    if (told.line) await this.#tell(plan, told);
    else this.#pass(plan, told);
    this.next = n + 1;
    this.save();
    if (this.given.pauseMs) await this.given.sleep(this.given.pauseMs);
    const took = Date.now() - began;
    this.turnMs = this.turnMs ? this.turnMs * 0.8 + took * 0.2 : took;
  }

  #plan(n: number): Plan {
    const { voices, chapter, chapterTurn, opening, last, asks, guests, seed } = this;
    return planTurn({
      n, seed, chapter, chapterTurn, opening, last, asks, guests,
      starts: chapterTurn === 0 || !this.session,
      sofar: this.#carried(),
      cast: voices.cast,
      narrator: voices.narrator,
      narration: this.given.castFile.narration,
      nextNarration: () => this.narrations++,
      voiceFor: this.guestVoices.voiceFor,
    });
  }

  async #recover({ n, who }: Plan, error: unknown): Promise<void> {
    if (this.given.stopping()) await forever();
    this.now = null;
    this.failures += 1;
    this.log(`turn ${n} failed (${this.failures}/${MAX_FAILURES}): ${error instanceof Error && error.message ? error.message : error}`);
    this.feed.emit({ type: "skip", n, who: who.id });
    if (this.failures >= MAX_FAILURES) throw error;
    await this.#rotate("recovering from a failed turn");
  }

  async #write(plan: Plan): Promise<Told> {
    const { n, who, kind, name, seed, question, ask, guest } = plan;
    const chain = this.chain();
    if (chain.keys) await chain.llm.fundStepPayer();
    const firstSlot = (await chain.node.connection.getSlot("processed")) + 1;
    this.now = { n, who: who.id, kind };
    const prompt = await this.given.encode(`<|im_end|>\n<|im_start|>user\n${question}<|im_end|>\n<|im_start|>assistant\n`);
    this.feed.emit({ type: "turn", n, chapter: this.chapter, who: who.id, name, kind, seed, promptTokens: prompt.length, question, ask, guest });
    const cosigners = this.#signersOf(who);
    const { session, promptTx } = await this.#askModel(plan, prompt, cosigners);
    const replyStart = (await session.read()).nPrompt;
    const drawn = await drawLine({ feed: this.feed, session, plan, prompt, replyStart, recent: this.#recentTexts(question), cosigners, lane: this.given.lane });
    if (drawn.kept < drawn.answer.tokens.length) await session.rewind(replyStart + drawn.kept);
    const slots = [firstSlot, await chain.node.connection.getSlot("processed")];
    this.now = null;
    return { ...drawn, promptTx, slots };
  }

  async #askModel({ starts, seed }: Plan, prompt: number[], cosigners: Keypair[]): Promise<{ session: StorySession; promptTx: string }> {
    const { session } = this;
    if (session) {
      if (starts) await session.rewind(this.systemIds.length);
      return { session, promptTx: await session.append(prompt, CHAT_MAX_NEW, cosigners) };
    }
    const { llm, model } = this.chain();
    const made = await this.given.Session.create(llm, model, { prompt: [...this.systemIds, ...prompt], maxNew: CHAT_MAX_NEW, sampling: { ...CHAT_SAMPLING, seed }, cosigners });
    this.session = made;
    return { session: made, promptTx: made.lastTx };
  }

  #recentTexts(question: string): string[] {
    const narrations = this.lines.filter(({ who }) => who === "narrator").slice(-ECHO_NARRATIONS);
    return [question, ...[...this.lines.slice(-ECHO_LINES), ...narrations].map(({ text }) => text)];
  }

  #spoke({ n, narrate, who }: Plan): void {
    if (narrate) return;
    this.last = who;
    who.spokeAt = n;
  }

  #pass(plan: Plan, { steps, dropped, slots, promptTx }: Told): void {
    const { n, starts, who, name, kind, question, seed, asked, visit, guest } = plan;
    this.#spoke(plan);
    const again = asked && this.asks ? this.asks.passed(asked, n) : false;
    if (visit) this.guests?.passed();
    const ask = plan.ask && { ...plan.ask, again };
    const session = this.#sessionAddress();
    this.feed.emit({ type: "pass", n, who: who.id, name, stepTxs: steps, slots, session, promptTx, ask, guest });
    this.#keep({ type: "pass", n, chapter: this.chapter, opens: starts || undefined, who: who.id, name, kind, question, seed, dropped, stepTxs: steps, slots, promptTx, session, ask, guest });
    this.log(`${String(n).padStart(4)} ${who.handle.padEnd(6)} (no line after 3 tries)`);
    this.#growLikes(n);
  }

  async #tell(plan: Plan, told: Told): Promise<void> {
    this.#count(plan, told);
    this.#answerReaders(plan, told);
    this.#publish(plan, told);
    this.#growLikes(plan.n);
    if (plan.narrate) this.lastNarration = told.line;
    await this.#endChapterIfDue(plan, told);
    if (this.lines.length > LINES_MAX) this.lines.splice(0, this.lines.length - LINES_KEPT);
    trimLines([...this.voices.all, ...this.guestVoices.all()]);
    if (!this.given.kept && this.turnsOnChain >= this.given.seasonTurns) await this.#rotate("scheduled fresh chain");
  }

  #count(plan: Plan, { line, kept }: Told): void {
    const { who } = plan;
    this.turnsOnChain += 1;
    this.lines.push({ who: who.id, name: who.name, text: line });
    who.lines.push(line);
    who.spoken = (who.spoken || 0) + 1;
    who.chainLines = (who.chainLines || 0) + 1;
    who.tokens += kept;
    this.#spoke(plan);
  }

  #answerReaders({ n, narrate, who, to, asked, visit }: Plan, { line, promptTx, slots }: Told): void {
    if (asked) this.asks?.answered(asked, { n, who: who.id, line, promptTx, slots });
    if (visit) this.guests?.wrote({ n, who: narrate ? null : who.name, line });
    else if (!narrate) {
      const readers = new Set([who.guest?.wallet, to === who ? undefined : to.guest?.wallet]);
      for (const wallet of readers) if (wallet) this.guests?.noteLine(wallet, { n, who: who.name, line });
    }
  }

  #publish({ n, starts, narrate, who, name, kind, question, seed, ask, guest }: Plan, { answer, steps, dropped, line, kept, promptTx, slots }: Told): void {
    const { lane } = this.given;
    const { ms } = answer;
    const session = this.#sessionAddress();
    const answerSlot = lane ? answer.slots[1] : undefined;
    this.feed.emit({ type: "end", n, who: who.id, name, line, tokens: kept, stepTxs: steps, slots, answerSlot, ms, session, prompt: question, promptTx, ask, guest: guest && { ...guest, said: this.guests?.saidOf(guest.wallet) } });
    this.#keep({ type: "line", n, chapter: this.chapter, opens: starts || undefined, who: who.id, name, kind, question, line, raw: this.session?.text(answer.tokens.slice(0, kept)), seed, dropped: dropped.length ? dropped : undefined, tokens: kept, stepTxs: steps, slots, answerSlot, promptTx, session, ms, ask, guest });
    this.recentTurns.unshift({ n, who: who.id, name: who.name, line, tokens: kept, stepTxs: steps, slots, answerSlot, session, promptTx, ask });
    if (this.recentTurns.length > RECENT_TURNS) this.recentTurns.pop();
    this.log(`${String(n).padStart(4)} ${who.handle.padEnd(6)} ${narrate ? line : `"${line}"`}   (${lane ? `on the lane, block ${answer.slots[1]}` : `${steps} Steps`}, ${(ms / 1000).toFixed(1)} s)`);
  }

  async #endChapterIfDue({ starts, narrate }: Plan, { line }: Told): Promise<void> {
    const { info, debug } = this.given;
    if (!this.session) return;
    const { tokens } = await this.session.read();
    if (debug) this.log(`---- the story the model reads (${tokens.length} tokens):\n${this.session.text(tokens)}\n----`);
    if (this.chapterTurn >= CHAPTER_TURNS || tokens.length > info.max_seq - CHAT_ROOM || (narrate && !starts && THE_END.test(line))) this.#newChapter();
  }
}

export async function openStory({ log = (line) => console.error(line), ...given }: StoryGiven & { log?: Log }): Promise<Story> {
  const voices = castVoices(given.castFile);
  const system = chatSystem(voices.cast);
  const systemIds = [given.info.bos, ...(await given.encode(`system\n${system}`))];
  return new Story({ ...given, log }, { voices, system, systemIds });
}
