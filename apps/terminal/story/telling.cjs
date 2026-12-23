"use strict";

const { Transcript } = require("../record/index.cjs");
const { openAsks } = require("./asks-log.cjs");
const { openPages } = require("./posting.cjs");
const { updateLikes, storyPersona, chapterOpening, chatSystem } = require("./characters.cjs");
const { castVoices, savedVoices, restoreVoices, trimLines, guestVoices } = require("./voices.cjs");
const { planTurn } = require("./plan.cjs");
const { drawLine, CHAT_MAX_NEW } = require("./drawing.cjs");
const { reattach } = require("./session.cjs");

// Recent words count 1.25 times less (the last 64 positions, punctuation exempt), which keeps a
// small model out of loops; at 1.3 its grammar starts to fray.
const CHAT_SAMPLING = { temp: 1.0, minP: 0.1, repeat: 1.25, repeatWindow: 64 };
const CHAPTER_TURNS = 16; // a small model starts to repeat itself in a long chapter
const CHAT_ROOM = 220; // positions kept free for the next turn; less starts a new chapter
const LIKES_EVERY = 6;
const MAX_FAILURES = 5;
const RECENT_TURNS = 12;
const THE_END = /happily ever after|\bthe end\b/i;

// The record of the story. If its file can't be opened, the story goes on without one.
function openRecord(file, log) {
  if (!file) return null;
  try {
    return new Transcript(file);
  } catch (e) {
    log(`no record of the story is being kept: ${file}: ${e.message}`);
    return null;
  }
}

// The story's pages on Solana, where they're switched on and the story has a record.
function startPages(settings, record, log) {
  if (!settings) return null;
  if (!record) {
    log("the story's pages aren't being posted: the story has no record here (TERMINAL_STATE)");
    return null;
  }
  try {
    return openPages({ ...settings, file: record.file, say: log });
  } catch (e) {
    log(`the story's pages aren't being posted: ${e.message}`);
    return null;
  }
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
class Story {
  constructor(given, { voices, system, systemIds }) {
    const { feed, saved, chain, log } = given;
    this.given = given;
    this.feed = feed;
    this.log = log;
    this.chain = chain;
    this.saved = saved;
    this.voices = voices;
    this.system = system;
    this.systemIds = systemIds;
    const genesis = chain().node.genesis.genesis_blockhash;
    // The saved story was written on this very chain (kept across the restart), or on an older one.
    this.sameChain = Boolean(saved && !chain().node.fresh && saved.genesis === genesis);
    this.chainNo = saved ? (this.sameChain ? saved.chainNo : saved.chainNo + 1) : 1;
    this.turnsOnChain = this.sameChain ? saved.turnsOnChain || 0 : 0;
    this.seed = saved ? saved.seed : given.seed;
    this.session = null; // the story session on the current chain (made on its first turn)
    this.now = null; // the turn being written, for the explorer: { n, who, kind }
    this.turnNow = 0;
    this.recentTurns = [];
    this.lines = [];
    this.last = null;
    this.chapter = 1;
    this.chapterTurn = 0; // turns in this chapter so far; 0 starts it
    // When the chapter being written began: a character's lines in one chapter show together on
    // its reader's profile.
    this.chapterAt = new Date().toISOString();
    this.turnMs = 0;
    this.opening = null;
    // Where the story stopped: the narrator's last line before this chapter, which the chapter's
    // first question begins with (`soFar`).
    this.sofar = null;
    this.lastNarration = null; // the narrator's latest line in the chapter being written
    this.failures = 0;
    this.narrations = this.seed; // which narrator question comes next
    this.next = 1; // the turn to write next
    this.begun = false;
    this.picks = null;
    this.profiles = null;
    this.guests = null;
    this.asks = given.asks
      ? openAsks({ file: given.asks.file, cast: this.castNames(), chain: genesis, saved: this.sameChain ? saved.asks : null, onNoted: (entry) => this.profiles && this.profiles.noteAsk(entry), emit: feed.emit, log })
      : null;
    this.record = openRecord(given.recordFile, log);
    this.pages = startPages(given.pages, this.record, log);
  }

  castNames() {
    return this.voices.all.map((v) => ({ id: v.id, name: v.name }));
  }

  async carryOn({ picks, profiles }) {
    this.picks = picks;
    this.profiles = profiles;
    this.guests = profiles && profiles.guests;
    this.guestVoices = guestVoices((wallet) => this.guests.staying(wallet));
    if (!this.sameChain || !this.saved.session) return;
    this.session = await reattach(this.given.Session, this.chain(), this.saved.session, this.systemIds);
    this.log(this.session ? `the story session ${this.saved.session} carries on` : `the story session ${this.saved.session} can't carry on: starting a new one`);
  }

  sessionOf() {
    return this.session ? this.session.session.toBase58() : null;
  }

  // Who co-signs a voice's turns (its own key), where the chain has post-quantum keys.
  signersOf(v) {
    const { keys } = this.chain();
    return keys && keys.voices[v.id] ? [keys.voices[v.id]] : [];
  }

  signerOf(v) {
    return this.signersOf(v).map((k) => k.publicKey.toBase58())[0] || null;
  }

  modelInfo() {
    const { info, kept } = this.given;
    const { model, node } = this.chain();
    return {
      name: info.name,
      sha256: info.fingerprint,
      bytes: info.blob_len,
      parts: model.parts.map((p) => p.toBase58()),
      program: node.program.toBase58(),
      modelAccount: model.address.toBase58(),
      rpc: node.url,
      // Placed in the chain's first block, not uploaded; all voices share one session.
      genesis: true,
      shared: true,
      // The chain carries on across restarts (snapshots), instead of starting fresh.
      kept,
    };
  }

  castInfo() {
    return this.voices.all.map((v) => ({ id: v.id, name: v.name, handle: v.handle, color: v.color, persona: v === this.voices.narrator ? null : storyPersona(v), session: this.sessionOf(), signer: this.signerOf(v), lines: v.spoken || 0, tokens: v.tokens, traits: v.likes }));
  }

  hello() {
    return {
      type: "hello",
      run: this.feed.run,
      chain: this.chainNo,
      model: this.modelInfo(),
      cast: this.castInfo(),
      started: new Date(this.feed.started).toISOString(),
      // Whether readers can ask the cast a question, how long one may be and how many wait.
      asks: this.asks ? this.asks.info() : null,
      // Whether readers can send picks on the story's lines, and how many have been sent.
      picks: this.picks ? this.picks.info() : null,
      // Whether readers can make a profile and put a character of their own into the story:
      // the lists it is made from, how long a name may be, and how many wait.
      guests: this.profiles ? this.profiles.info() : null,
      // The readers' characters in the story, for the cast beside it (apps/terminal/profile).
      readers: this.guests ? this.guests.listing() : undefined,
    };
  }

  info() {
    const session = this.sessionOf();
    return {
      turn: this.turnNow,
      chain: this.chainNo,
      turnsOnChain: this.turnsOnChain,
      session,
      // The Step path's cache accounts; a lane conversation has none (its answers are in the
      // conversation's own account, `session`).
      cacheParts: this.session && this.session.kv ? this.session.kv.map((k) => k.toBase58()) : [],
      now: this.now,
      cast: this.voices.all.map((v) => ({ id: v.id, name: v.name, handle: v.handle, session, signer: this.signerOf(v), lines: v.spoken || 0, linesOnChain: v.chainLines || 0 })),
      asks: this.asks ? this.asks.info() : null,
      // The record of the story at /feed/story: its length and the hash of its last entry.
      record: this.record ? this.record.info() : null,
      // The story's pages on Solana: the program, the record's account there, how many pages
      // this run has posted, the last of them, and what went wrong if the last try failed.
      pages: this.pages ? this.pages.info() : null,
      turns: this.recentTurns,
    };
  }

  keep(entry) {
    if (!this.record) return;
    const whole = { chain: this.chainNo, ...entry };
    // A line that's in the record can be dealt to readers, under its hash there.
    if (this.record.add(whole) && this.picks) this.picks.addLine(whole, this.record.head);
  }

  // What it takes to follow the entries after it: the chain, the model, what the model is told
  // before the first question of every chapter (`system`), how its words are drawn, and the
  // turn that comes next.
  keepStart(turn) {
    const { info } = this.given;
    const { node } = this.chain();
    this.keep({ type: "start", genesis: node.genesis.genesis_blockhash, program: node.program.toBase58(), model: { name: info.name, sha256: info.fingerprint }, system: this.system, sampling: { ...CHAT_SAMPLING, maxNew: CHAT_MAX_NEW }, next: turn });
  }

  save() {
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
      // The chain and story session it's on, so a restart on the same chain carries on with them.
      genesis: this.chain().node.genesis.genesis_blockhash,
      session: this.sessionOf(),
      turnsOnChain: this.turnsOnChain,
      last: this.last ? this.last.id : null,
      voices: savedVoices(this.voices.all),
      lines: this.lines.slice(-200),
      asks: this.asks ? this.asks.toJSON() : undefined,
      picks: this.picks ? this.picks.toJSON() : undefined,
      guests: this.guests ? this.guests.toJSON() : undefined,
    });
  }

  leaveTurn() {
    if (this.now) this.feed.emit({ type: "skip", n: this.now.n, who: this.now.who });
  }

  pickUp(saved) {
    restoreVoices(this.voices.all, saved.voices, { sameChain: this.sameChain });
    this.lines.push(...saved.lines);
    this.chapter = saved.chapter;
    // The chapter the stop cut short hands on its last narration, like any other.
    this.sofar = saved.lastNarration || saved.sofar || null;
    this.narrations = saved.narrations;
    this.last = this.voices.all.find((v) => v.id === saved.last) || null;
    this.next = saved.n;
    // Back after a stop, on the same chain (kept) or a new one; a new chapter either way.
    this.feed.emit({ type: "chain", chain: this.chainNo, reason: "update", kept: this.sameChain, model: this.modelInfo(), cast: this.castInfo() });
    this.newChapter();
    this.log(`picked up the story at turn ${this.next}, chapter ${this.chapter} (saved ${saved.savedAt})`);
  }

  newChapter() {
    // The chapter that ends hands on its last narration. One the narrator never wrote in (a
    // stop or a failed turn came first) leaves what was carried as it is.
    if (this.lastNarration) this.sofar = this.lastNarration;
    this.lastNarration = null;
    this.chapter += 1;
    this.chapterTurn = 0;
    this.chapterAt = new Date().toISOString();
    this.opening = chapterOpening(this.given.castFile.openings, this.chapter, this.seed);
    const { chapter, opening } = this;
    this.feed.emit({ type: "chapter", chapter, opening });
    this.keep({ type: "chapter", chapter, opening, sofar: this.carried() || undefined });
  }

  carried() {
    return this.given.soFar ? this.sofar : null;
  }

  growLikes(n) {
    if (n % LIKES_EVERY !== 0) return;
    const changed = updateLikes(this.voices.cast, this.given.castFile.topicOf);
    if (changed.length) this.feed.emit({ type: "cast", changed, cast: this.castInfo() });
  }

  async rotate(reason) {
    const { info, kept, restart, onNewChain, Session } = this.given;
    await restart();
    const { node } = this.chain();
    if (kept && !node.fresh) {
      // The same chain, restarted from its snapshot: the story session is still there.
      const at = this.sessionOf();
      this.session = at ? await reattach(Session, this.chain(), at, this.systemIds) : null;
      this.log(`chain ${this.chainNo} restarted (${reason})`);
      // The failed turn may have left part of a question or answer in the story: start the
      // chapter over from the setup.
      if (this.session) this.newChapter();
      return;
    }
    this.session = null;
    this.chainNo += 1;
    this.turnsOnChain = 0;
    if (this.asks) this.asks.reset(node.genesis.genesis_blockhash);
    onNewChain(node.genesis.genesis_blockhash);
    for (const v of this.voices.all) v.chainLines = 0;
    this.recentTurns.length = 0;
    this.keepStart(this.turnNow);
    this.feed.emit({ type: "chain", chain: this.chainNo, reason, model: this.modelInfo(), cast: this.castInfo() });
    this.log(`chain ${this.chainNo} (${reason}): ${info.name} at genesis on ${node.url}`);
  }

  async run() {
    this.begun = true;
    this.keepStart(this.saved ? this.saved.n : this.next);
    if (this.saved) this.pickUp(this.saved);
    while (this.next <= this.given.turns) await this.turn(this.next);
  }

  async turn(n) {
    this.turnNow = n;
    const began = Date.now();
    const plan = this.plan(n);
    if (this.guests) this.guests.announce();
    let drawn;
    try {
      drawn = await this.write(plan);
    } catch (e) {
      return this.recover(plan, e);
    }
    this.failures = 0;
    this.chapterTurn += 1;
    if (drawn.line) await this.tell(plan, drawn);
    else this.pass(plan, drawn);
    this.next = n + 1;
    this.save();
    if (this.given.pauseMs) await this.given.sleep(this.given.pauseMs);
    // What a turn took, pause included, kept as a moving average for the wait a reader is told.
    const took = Date.now() - began;
    this.turnMs = this.turnMs ? this.turnMs * 0.8 + took * 0.2 : took;
    return undefined;
  }

  plan(n) {
    const { voices, chapter, chapterTurn, opening, last, asks, guests, seed } = this;
    return planTurn({
      n, seed, chapter, chapterTurn, opening, last, asks, guests,
      starts: chapterTurn === 0 || !this.session,
      sofar: this.carried(),
      cast: voices.cast,
      narrator: voices.narrator,
      narration: this.given.castFile.narration,
      nextNarration: () => this.narrations++,
      voiceFor: this.guestVoices.voiceFor,
    });
  }

  async recover({ n, who }, e) {
    await (this.given.stopping() ? new Promise(() => {}) : null);
    this.now = null;
    this.failures += 1;
    this.log(`turn ${n} failed (${this.failures}/${MAX_FAILURES}): ${e && e.message ? e.message : e}`);
    this.feed.emit({ type: "skip", n, who: who.id });
    if (this.failures >= MAX_FAILURES) throw e;
    await this.rotate("recovering from a failed turn");
  }

  async write(plan) {
    const { n, who, kind, name, seed, question, ask, guest } = plan;
    const chain = this.chain();
    // Rarely: tops up the key that pays for Steps (before the line's own blocks begin).
    if (chain.keys) await chain.llm.fundStepPayer();
    // The newest block is already made: this line's first transaction lands in the next one.
    const firstSlot = (await chain.node.connection.getSlot("processed")) + 1;
    this.now = { n, who: who.id, kind };
    const prompt = await this.given.encode(`<|im_end|>\n<|im_start|>user\n${question}<|im_end|>\n<|im_start|>assistant\n`);
    this.feed.emit({ type: "turn", n, chapter: this.chapter, who: who.id, name, kind, seed, promptTokens: prompt.length, question, ask, guest });
    const cosigners = this.signersOf(who);
    const promptTx = await this.askModel(plan, prompt, cosigners);
    const replyStart = (await this.session.read()).nPrompt;
    const drawn = await drawLine({ feed: this.feed, session: this.session, plan, prompt, replyStart, recent: this.recentTexts(question), cosigners, lane: this.given.lane });
    // The story keeps only what the line used (an empty turn keeps nothing of its answer).
    if (drawn.kept < drawn.r.tokens.length) await this.session.rewind(replyStart + drawn.kept);
    // The blocks of this line: from its question to the last word taken back.
    const slots = [firstSlot, await chain.node.connection.getSlot("processed")];
    this.now = null;
    return { ...drawn, promptTx, slots };
  }

  async askModel({ starts, seed }, prompt, cosigners) {
    if (this.session) {
      if (starts) await this.session.rewind(this.systemIds.length);
      return this.session.append(prompt, CHAT_MAX_NEW, cosigners);
    }
    const { llm, model } = this.chain();
    this.session = await this.given.Session.create(llm, model, { prompt: [...this.systemIds, ...prompt], maxNew: CHAT_MAX_NEW, sampling: { ...CHAT_SAMPLING, seed }, cosigners });
    return this.session.lastTx;
  }

  recentTexts(question) {
    // The narrator's own last few lines too, which fall further back.
    const narration = this.lines.filter((l) => l.who === "narrator").slice(-4).map((l) => l.text);
    return [question, ...this.lines.slice(-8).map((l) => l.text), ...narration];
  }

  // A passed turn still counts as theirs, so someone else speaks next.
  spoke({ n, narrate, who }) {
    if (narrate) return;
    this.last = who;
    who.spokeAt = n;
  }

  pass(plan, { steps, dropped, slots, promptTx }) {
    const { n, starts, who, name, kind, question, seed, asked, visit, guest } = plan;
    this.spoke(plan);
    const again = asked ? this.asks.passed(asked, n) : false;
    if (visit) this.guests.passed();
    const ask = plan.ask && { ...plan.ask, again };
    const session = this.sessionOf();
    this.feed.emit({ type: "pass", n, who: who.id, name, stepTxs: steps, slots, session, promptTx, ask, guest });
    this.keep({ type: "pass", n, chapter: this.chapter, opens: starts || undefined, who: who.id, name, kind, question, seed, dropped, stepTxs: steps, slots, promptTx, session, ask, guest });
    this.log(`${String(n).padStart(4)} ${who.handle.padEnd(6)} (no line after 3 tries)`);
    this.growLikes(n);
  }

  async tell(plan, drawn) {
    this.count(plan, drawn);
    this.answerReaders(plan, drawn);
    this.publish(plan, drawn);
    this.growLikes(plan.n);
    if (plan.narrate) this.lastNarration = drawn.line;
    await this.endChapterIfDue(plan, drawn);
    if (this.lines.length > 400) this.lines.splice(0, this.lines.length - 200);
    trimLines([...this.voices.all, ...this.guestVoices.all()]);
    if (!this.given.kept && this.turnsOnChain >= this.given.seasonTurns) await this.rotate("scheduled fresh chain");
  }

  count(plan, { line, kept }) {
    const { who } = plan;
    this.turnsOnChain += 1;
    this.lines.push({ who: who.id, name: who.name, text: line });
    who.lines.push(line);
    who.spoken = (who.spoken || 0) + 1;
    who.chainLines = (who.chainLines || 0) + 1;
    who.tokens += kept;
    this.spoke(plan);
  }

  answerReaders({ n, narrate, who, to, asked, visit }, { line, promptTx, slots }) {
    if (asked) this.asks.answered(asked, { n, who: who.id, line, promptTx, slots });
    if (visit) this.guests.wrote({ n, who: narrate ? null : who.name, line });
    else if (!narrate) {
      // A line said by or to a reader's character in the story is kept for its reader.
      if (who.guest) this.guests.noteLine(who.guest.wallet, { n, who: who.name, line });
      if (to.guest && to !== who) this.guests.noteLine(to.guest.wallet, { n, who: who.name, line });
    }
  }

  publish({ n, starts, narrate, who, name, kind, question, seed, ask, guest }, { r, steps, dropped, line, kept, promptTx, slots }) {
    const { lane } = this.given;
    const session = this.sessionOf();
    // On the lane: the block the line's answer is in (its `session` is then a conversation).
    const answerSlot = lane ? r.slots[1] : undefined;
    // A reader's character's line carries how many lines it has said, so a page that sees the
    // event twice (a reconnect) still counts right.
    this.feed.emit({ type: "end", n, who: who.id, name, line, tokens: kept, stepTxs: steps, slots, answerSlot, ms: r.ms, session, prompt: question, promptTx, ask, guest: guest && { ...guest, said: this.guests.saidOf(guest.wallet) } });
    this.keep({ type: "line", n, chapter: this.chapter, opens: starts || undefined, who: who.id, name, kind, question, line, raw: this.session.text(r.tokens.slice(0, kept)), seed, dropped: dropped.length ? dropped : undefined, tokens: kept, stepTxs: steps, slots, answerSlot, promptTx, session, ms: r.ms, ask, guest });
    this.recentTurns.unshift({ n, who: who.id, name: who.name, line, tokens: kept, stepTxs: steps, slots, answerSlot, session, promptTx, ask });
    if (this.recentTurns.length > RECENT_TURNS) this.recentTurns.pop();
    this.log(`${String(n).padStart(4)} ${who.handle.padEnd(6)} ${narrate ? line : `"${line}"`}   (${lane ? `on the lane, block ${r.slots[1]}` : `${steps} Steps`}, ${(r.ms / 1000).toFixed(1)} s)`);
  }

  async endChapterIfDue({ starts, narrate }, { line }) {
    const { info, debug } = this.given;
    const after = await this.session.read();
    const used = after.tokens.length;
    if (debug) this.log(`---- the story the model reads (${used} tokens):\n${this.session.text(after.tokens)}\n----`);
    if (this.chapterTurn >= CHAPTER_TURNS || used > info.max_seq - CHAT_ROOM || (narrate && !starts && THE_END.test(line))) this.newChapter();
  }
}

async function openStory({ log = (m) => console.error(m), ...given }) {
  const voices = castVoices(given.castFile);
  // The system message, computed once per chain: every chapter starts right after it.
  const system = chatSystem(voices.cast);
  const systemIds = [given.info.bos, ...(await given.encode(`system\n${system}`))];
  return new Story({ ...given, log }, { voices, system, systemIds });
}

module.exports = { openStory };
