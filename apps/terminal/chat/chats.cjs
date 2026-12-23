// Readers' own terminals (apps/site/terminal/): each reader talks to the model in a conversation of
// their own, on the live story's chain. Every message they send and every word of every reply
// is a transaction there, as public as the story itself, and the page says so.
//
// The chain keeps a few sessions for readers (`slots`), made once and reused. A conversation
// borrows one while it's in use, and its next message is appended to that session, so only the
// new words are computed. A conversation that lost its session (another reader needed it, or
// the chain was started again) or filled it gets one again, started over from the system
// message and as many of its latest turns as fit. At most `running` replies are written at
// once; the rest wait in line, and the live story keeps going beside them.
//
// Conversations live in memory, so a restart of the terminal ends them. The sessions'
// addresses are kept in a file beside the terminal's state, so a restart uses the same
// accounts again instead of making more.
//
//   Chats                      the conversations, the line and the sessions they borrow
//   ChatRooms                  the models a reader can choose from, each with a Chats of its
//                              own; one can be kept for NEURON holders (holders.cjs)
//   chainBackend(...)          what Chats asks of the chain: start, append, run a reply
//   cleanMessage(raw)          a reader's message as it will be sent, or a ChatError
//
// On a chain with the model lane (server.cjs --lane) the sessions are lane conversations
// (lane.cjs LaneSession), driven the same way: a message is one transaction, and the node
// writes the reply into a later block.
//
// The HTTP side is in routes.cjs: POST /feed/chat ({ text, chat?, model?, pass? }) sends a
// message and GET /feed/chat/events?chat=<id> streams the conversation (Server-Sent Events).
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { PublicKey } = require("@solana/web3.js");
const { DONE } = require("../../../packages/lane-client/lane.cjs");
const { blocked } = require("../words/index.cjs");

const LIMITS = {
  textMax: 500, // characters in one message
  maxNew: 192, // word pieces (tokens) in one reply
  maxSeq: 1024, // positions a reader's session holds: the system message and recent turns
  slots: 3, // sessions on the chain for readers, reused
  running: 2, // replies written at the same time (fewer than slots)
  queueMax: 12, // messages waiting; past that the terminal says it's busy
  perClientChats: 3, // conversations one reader (one address) keeps open
  perClientHour: 40, // messages one reader may send in an hour
  maxChats: 300, // conversations kept at once, everyone's
  keepTurns: 40, // turns a conversation remembers (for starting a session over)
  idleMs: 30 * 60_000, // a conversation nobody is watching closes after this long unused
  watchedIdleMs: 3 * 3600_000, // and one that a page still has open, after this long
  progressMs: 1000, // how often a page hears how a reply's work is going
};

// The system message every conversation starts from: SmolLM2's own default, which it was
// trained with, and a request to keep answers short. Tried on the host against a plain "You
// are a helpful assistant" (which had it answer about "our products" and "the Android
// operating system") and the default alone (long, listy answers), it described itself
// plainly and kept to the point. No facts about Neuron Network: a small model repeats them
// back wrong, so the page says what it is instead.
const SYSTEM = "You are a helpful AI assistant named SmolLM, trained by Hugging Face. Keep your answers short and clear.";
// Another family's model starts from its own default the same way, unless its entry on the
// readers' list gives a message of its own.
const SYSTEMS = [[/^qwen/i, "You are Qwen, created by Alibaba Cloud. You are a helpful assistant. Keep your answers short and clear."]];
const systemFor = (name) => (SYSTEMS.find(([named]) => named.test(name)) || [null, SYSTEM])[1];

// What a reply ended on, in words a page shows.
const ENDED = { [DONE.ended]: "ended", [DONE.full]: "full", [DONE.limit]: "limit" };

class ChatError extends Error {
  constructor(code, status, message, retryIn) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryIn = retryIn;
  }
}

/**
 * A reader's message as it will be sent: spaces collapsed, trimmed. Throws a ChatError when
 * it's empty or too long, holds control characters or a chat format's markers (`<|`, `|>`,
 * which would let a message pose as the system or the model), or says something blocked (the
 * same list as readers' questions: everything here is written on a public chain).
 */
function cleanMessage(raw, textMax = LIMITS.textMax) {
  if (typeof raw !== "string") throw new ChatError("text", 400, "Type a message first.");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw)) throw new ChatError("text", 400, "That message has characters that can't be sent. Type it again.");
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) throw new ChatError("text", 400, "Type a message first.");
  if (text.length > textMax) throw new ChatError("text", 400, `A message can be up to ${textMax} characters. That one is ${text.length}.`);
  if (/<\||\|>/.test(text)) throw new ChatError("text", 400, "A message can't contain <| or |>.");
  if (blocked(text)) throw new ChatError("blocked", 400, "That can't be written on the chain. Try saying it another way.");
  return text;
}

class Chats {
  /**
   * `backend` does the chain's part (chainBackend, or a stand-in in tests). `limits` override
   * LIMITS; `now` is the clock; `log` hears what went wrong (never a reader's words).
   */
  constructor(backend, { limits = {}, now = () => Date.now(), log = () => {} } = {}) {
    this.backend = backend;
    this.L = { ...LIMITS, ...limits };
    if (this.L.slots <= this.L.running) throw new Error("chats: there must be more sessions than replies written at once");
    this.now = now;
    this.log = log;
    this.chats = new Map();
    this.queue = [];
    this.running = 0;
    this.slots = Array.from({ length: this.L.slots }, (_, i) => ({ i, owner: null, busy: false, used: 0 }));
    this.sent = new Map(); // client -> times of messages in the last hour
    this.served = 0; // replies finished since the start
  }

  /** How things stand, for /feed/health and the page. */
  info() {
    return { open: this.chats.size, waiting: this.queue.length, writing: this.running, replies: this.served, textMax: this.L.textMax, maxNew: this.L.maxNew };
  }

  /**
   * Sends `raw` from `client` in conversation `id` (null: a new one). Returns { chat, turn,
   * ahead }: the conversation's id, the message's number in it, and how many messages are
   * in line before it. Throws a ChatError a page can show.
   */
  send(id, raw, client) {
    const text = cleanMessage(raw, this.L.textMax);
    let chat = null;
    if (id != null) {
      chat = typeof id === "string" ? this.chats.get(id) : null;
      if (!chat) throw new ChatError("gone", 404, "That conversation has ended.");
      if (chat.client !== client) chat.client = client; // a reader whose address changed
      if (chat.now) throw new ChatError("busy", 409, "Wait for the answer to your last message.");
    }
    const t = this.now();
    const times = (this.sent.get(client) || []).filter((s) => s > t - 3600_000);
    if (times.length >= this.L.perClientHour) {
      throw new ChatError("rate", 429, `That's ${this.L.perClientHour} messages in an hour, the most one reader can send. Try again later.`, Math.ceil((times[0] + 3600_000 - t) / 1000));
    }
    if (this.queue.length >= this.L.queueMax) throw new ChatError("full", 503, "Too many people are talking to the model right now. Try again in a minute.", 60);
    if (!chat) chat = this.open(client);
    times.push(t);
    this.sent.set(client, times);
    const n = chat.count + 1;
    chat.count = n;
    chat.last = t;
    chat.now = { n, text, state: "waiting", ahead: this.queue.length, reply: "", session: null, promptTx: null, sent: 0 };
    this.queue.push(chat);
    this.emit(chat, { type: "you", turn: n, text });
    this.pump();
    return { chat: chat.id, turn: n, ahead: Math.max(0, this.queue.indexOf(chat)) };
  }

  /** A new conversation for `client`, closing their oldest if they have too many open. */
  open(client) {
    const mine = [...this.chats.values()].filter((c) => c.client === client);
    for (const c of mine.sort((a, b) => a.last - b.last)) {
      if (mine.length < this.L.perClientChats) break;
      if (c.now) continue;
      this.close(c, "You opened another conversation, so this one ended.");
      mine.splice(mine.indexOf(c), 1);
    }
    if (mine.length >= this.L.perClientChats) throw new ChatError("many", 429, "You have too many conversations open. Wait for an answer to finish.");
    if (this.chats.size >= this.L.maxChats) {
      const oldest = [...this.chats.values()].filter((c) => !c.now).sort((a, b) => a.last - b.last)[0];
      if (!oldest) throw new ChatError("full", 503, "Too many people are talking to the model right now. Try again in a minute.", 60);
      this.close(oldest, "This conversation ended to make room for new ones.");
    }
    const id = crypto.randomBytes(12).toString("base64url");
    const chat = { id, client, created: this.now(), last: this.now(), count: 0, turns: [], now: null, slot: null, pos: 0, subs: new Set() };
    this.chats.set(id, chat);
    return chat;
  }

  /**
   * A page watching conversation `id`: `write(event)` hears a hello with the whole
   * conversation so far, then everything that happens in it. Returns a function that stops
   * it, or null when there's no such conversation.
   */
  watch(id, write) {
    const chat = typeof id === "string" ? this.chats.get(id) : null;
    if (!chat) return null;
    write(this.hello(chat));
    chat.subs.add(write);
    return () => chat.subs.delete(write);
  }

  hello(chat) {
    const now = chat.now && { turn: chat.now.n, text: chat.now.text, state: chat.now.state, ahead: chat.now.ahead, reply: chat.now.reply, session: chat.now.session, promptTx: chat.now.promptTx, sent: chat.now.sent };
    return {
      type: "hello",
      chat: chat.id,
      model: this.backend.model,
      textMax: this.L.textMax,
      turns: chat.turns.map((t) => ({ turn: t.n, text: t.text, reply: t.reply, ...t.stats })),
      now,
      waiting: this.queue.length,
    };
  }

  emit(chat, ev) {
    for (const write of chat.subs) {
      try {
        write(ev);
      } catch (_) {
        chat.subs.delete(write);
      }
    }
  }

  close(chat, message) {
    this.emit(chat, { type: "closed", message });
    if (chat.slot && chat.slot.owner === chat) chat.slot.owner = null;
    chat.subs.clear();
    this.chats.delete(chat.id);
    const i = this.queue.indexOf(chat);
    if (i >= 0) this.queue.splice(i, 1);
  }

  /** Closes conversations that have been left; call it every minute or so. */
  sweep() {
    const t = this.now();
    for (const chat of [...this.chats.values()]) {
      if (chat.now) continue;
      const idle = t - chat.last;
      if (idle > this.L.watchedIdleMs || (idle > this.L.idleMs && !chat.subs.size)) this.close(chat, "This conversation ended after a long time without a message.");
    }
    for (const [client, times] of this.sent) {
      const recent = times.filter((s) => s > t - 3600_000);
      if (recent.length) this.sent.set(client, recent);
      else this.sent.delete(client);
    }
  }

  /** Starts what can start, and tells everyone waiting where they are in line. */
  pump() {
    while (this.running < this.L.running && this.queue.length) {
      const chat = this.queue.shift();
      this.running += 1;
      this.write(chat).finally(() => {
        this.running -= 1;
        this.pump();
      });
    }
    this.queue.forEach((chat, ahead) => {
      if (chat.now.ahead === ahead && chat.now.told) return;
      chat.now.ahead = ahead;
      chat.now.told = true;
      this.emit(chat, { type: "waiting", turn: chat.now.n, ahead });
    });
  }

  /** A session for `chat` to use now: its own, if another reader hasn't taken it. */
  slotFor(chat) {
    if (chat.slot && chat.slot.owner === chat && !chat.slot.busy) return { slot: chat.slot, own: true };
    // A session whose reader is waiting for an answer is kept for them, unless there's no other.
    let free = this.slots.filter((s) => !s.busy && (!s.owner || !s.owner.now || s.owner === chat));
    if (!free.length) free = this.slots.filter((s) => !s.busy);
    // An unowned session first (made ones before ones not made yet), then the one used longest ago.
    free.sort((a, b) => (!!a.owner - !!b.owner) || (this.backend.made(b) - this.backend.made(a)) || a.used - b.used);
    const slot = free[0];
    if (!slot) throw new Error("chats: no session free"); // can't happen: slots > running
    if (slot.owner && slot.owner !== chat) {
      slot.owner.slot = null;
      slot.owner.pos = 0;
    }
    slot.owner = chat;
    chat.slot = slot;
    chat.pos = 0;
    return { slot, own: false };
  }

  async write(chat) {
    const turn = chat.now;
    const b = this.backend;
    let slot = null;
    try {
      turn.state = "starting";
      this.emit(chat, { type: "starting", turn: turn.n });
      const ids = await b.turnIds(turn.text);
      const got = this.slotFor(chat);
      slot = got.slot;
      slot.busy = true;
      slot.used = this.now();
      // Appended where the session is this conversation's and has room for the message and a
      // whole reply; otherwise started over with as many of the latest turns as fit.
      const fits = (n) => n + ids.length + this.L.maxNew <= b.maxSeq;
      let start;
      let kept = null;
      if (got.own && b.holds(slot) && chat.pos > 0 && fits(chat.pos)) {
        start = await b.append(slot, ids, this.L.maxNew);
      } else {
        const turns = chat.turns.slice();
        const size = () => b.systemIds.length + turns.reduce((a, t) => a + t.ids.length + t.replyIds.length, 0);
        while (turns.length && !fits(size())) turns.shift();
        if (!fits(size())) throw new ChatError("long", 400, "That message is too long for the model to answer.");
        kept = turns.length;
        const prompt = [...b.systemIds, ...turns.flatMap((t) => [...t.ids, ...t.replyIds]), ...ids];
        start = await b.start(slot, prompt, this.L.maxNew);
      }
      Object.assign(turn, { state: "reading", session: start.session, promptTx: start.tx });
      this.emit(chat, { type: "start", turn: turn.n, session: start.session, promptTx: start.tx, kept, of: kept === null ? null : chat.turns.length });
      const decoder = new TextDecoder("utf-8");
      let told = 0;
      const out = await b.run(slot, {
        onTokens: (tokens) => {
          const text = decoder.decode(Buffer.concat(tokens.map((t) => b.piece(t))), { stream: true });
          if (turn.state !== "writing") turn.state = "writing";
          if (!text) return;
          turn.reply += text;
          this.emit(chat, { type: "text", turn: turn.n, text });
        },
        onProgress: ({ sent, writing }) => {
          turn.sent = sent;
          if (writing && turn.state === "reading") turn.state = "writing";
          if (this.now() - told < this.L.progressMs) return;
          told = this.now();
          this.emit(chat, { type: "work", turn: turn.n, sent, writing, lane: b.lane || undefined });
        },
      });
      const tail = decoder.decode();
      if (tail) {
        turn.reply += tail;
        this.emit(chat, { type: "text", turn: turn.n, text: tail });
      }
      chat.pos = out.nTokens;
      const stats = { tokens: out.tokens.length, steps: out.sent, slots: out.slots, ms: out.ms, ended: ENDED[out.done] || "ended", session: start.session, promptTx: start.tx };
      // On the lane: the block the answer is in (`session` is then a conversation).
      if (b.lane) stats.answerSlot = out.slots[1];
      chat.turns.push({ n: turn.n, text: turn.text, ids, replyIds: out.tokens, reply: turn.reply, stats });
      if (chat.turns.length > this.L.keepTurns) chat.turns.shift();
      this.served += 1;
      slot.fails = 0;
      this.emit(chat, { type: "end", turn: turn.n, reply: turn.reply, ...stats });
    } catch (e) {
      if (!(e instanceof ChatError)) this.log(`chats: a reply failed: ${e && e.message ? e.message : e}`);
      // The session may be anywhere now: whoever uses it next starts it over. One that fails
      // three times running is left on the chain and a new one made in its place.
      if (slot) {
        if (slot.owner === chat) slot.owner = null;
        chat.slot = null;
        chat.pos = 0;
        slot.fails = (slot.fails || 0) + 1;
        if (slot.fails >= 3) {
          this.backend.forget(slot);
          slot.fails = 0;
        }
      }
      this.emit(chat, { type: "error", turn: turn.n, message: e instanceof ChatError ? e.message : "The chain didn't finish this reply. Send your message again." });
    } finally {
      if (slot) slot.busy = false;
      chat.now = null;
      chat.last = this.now();
    }
  }
}

/**
 * The models readers can choose from: `rooms` is the team's list, each { id, name, line,
 * chats, holders? } with a Chats of its own, or `chats: null` while the room isn't open yet (a
 * model added to the chain later is read in the background, and its room gets its Chats when
 * that's done). `live()` is the set of ids of the models live on the chain now. A model is
 * offered when it is on the list, open and live; a chat stays in the room it was opened in, so
 * choosing another model is a new chat.
 *
 * A room that is gated is kept for wallets that hold NEURON. By default that is a room with
 * `holders: true`; `gated(room)` says it from a setting that can change while the service runs
 * (gate.cjs), and the next message follows it. Every message to a gated room, the
 * first and each one after, needs a pass that `passes` (a holders.cjs Holders) still takes. The
 * page is told the rule with it: { minUsd, minFrom } when a minimum in dollars applies or will.
 * Watching a conversation needs none: its words are on the chain for anyone to read.
 */
class ChatRooms {
  constructor(rooms, { live = () => new Set(), passes = null, gated = (room) => room.holders === true } = {}) {
    this.gated = gated;
    if (rooms.some((r) => r.holders) && !passes) throw new Error("chats: a model kept for holders needs a way to check who holds");
    this.rooms = rooms;
    this.live = live;
    this.passes = passes;
  }

  isLive(room) {
    return room.chats !== null && this.live().has(room.id);
  }

  offered() {
    const rule = this.passes && this.passes.rule ? this.passes.rule() : {};
    return this.rooms.filter((r) => this.isLive(r)).map((room) => ({ id: room.id, name: room.name, line: room.line, ...(this.gated(room) ? { holders: true, ...rule } : {}) }));
  }

  info() {
    const all = this.rooms.filter((r) => r.chats).map((r) => r.chats.info());
    const sum = (k) => all.reduce((a, i) => a + i[k], 0);
    return { open: sum("open"), waiting: sum("waiting"), writing: sum("writing"), replies: sum("replies"), textMax: Math.max(0, ...all.map((i) => i.textMax)) || LIMITS.textMax, maxNew: Math.max(0, ...all.map((i) => i.maxNew)) || LIMITS.maxNew, models: this.offered() };
  }

  roomOf(id) {
    return typeof id === "string" ? this.rooms.find((r) => r.chats && r.chats.chats.has(id)) || null : null;
  }

  /**
   * Like Chats.send, with `model`: the id of the model for a new chat (left out: the only one
   * live), and `pass`: the reader's holder pass, for a room kept for holders. Throws a
   * ChatError, or a holders.cjs HolderError when the pass isn't taken.
   */
  async send(id, raw, client, model = null, pass = null) {
    const room = this.roomFor(id, model);
    if (this.gated(room)) {
      await this.passes.check(pass);
      // Solana may have been asked meanwhile, and the model may have stopped running since.
      // (A chat that ended meanwhile is turned away by Chats.send.)
      if (!this.isLive(room)) throw new ChatError("stopped", 409, `${room.name} has stopped running on the chain. Choose another model.`);
    }
    return room.chats.send(id, raw, client);
  }

  /** The room a message goes to: conversation `id`'s, or for a new one (`id` null) `model`'s. */
  roomFor(id, model) {
    if (id != null) {
      const room = this.roomOf(id);
      if (!room) throw new ChatError("gone", 404, "That conversation has ended.");
      if (!this.isLive(room)) throw new ChatError("stopped", 409, `${room.name} has stopped running on the chain, so this conversation can't go on. Start a new one with another model.`);
      return room;
    }
    const live = this.rooms.filter((r) => this.isLive(r));
    if (model == null) {
      if (live.length > 1) throw new ChatError("model", 400, "Choose a model first.");
      if (!live[0]) throw new ChatError("stopped", 409, "No model is running on the chain right now. Try again later.");
      return live[0];
    }
    const room = this.rooms.find((r) => r.id === model);
    if (!room) throw new ChatError("model", 400, "That model isn't offered here.");
    if (!room.chats) throw new ChatError("stopped", 409, `${room.name} is still being opened here. Try again in a minute, or choose another model.`);
    if (!this.isLive(room)) throw new ChatError("stopped", 409, `${room.name} has stopped running on the chain. Choose another model.`);
    return room;
  }

  /**
   * What a private question to model `id` needs (apps/terminal/private): the model's address,
   * vocabulary size and BOS token, the most positions a conversation holds, how a message becomes
   * the tokens the model reads (the system message, then the message as a turn), and how tokens
   * read as words. Null for a model that isn't offered now, one kept for holders, or a room that
   * can't say where its model is.
   */
  wording(id) {
    const room = this.rooms.find((r) => r.id === id);
    if (!room || !room.address || !this.isLive(room) || this.gated(room)) return null;
    const b = room.chats.backend;
    return {
      id: room.id,
      name: room.name,
      address: room.address(),
      vocab: b.vocabSize,
      bos: b.bos,
      maxSeq: b.maxSeq,
      prompt: async (text) => [...b.systemIds, ...(await b.turnIds(text))],
      words: (tokens) => new TextDecoder("utf-8").decode(Buffer.concat(tokens.map((t) => b.piece(t)))),
    };
  }

  /** As wording, for the model at `address`. */
  wordingAt(address) {
    const room = this.rooms.find((r) => r.address && r.chats && r.address() === address);
    return room ? this.wording(room.id) : null;
  }

  watch(id, write) {
    const room = this.roomOf(id);
    return room ? room.chats.watch(id, write) : null;
  }

  sweep() {
    for (const r of this.rooms) if (r.chats) r.chats.sweep();
    if (this.passes) this.passes.sweep();
  }
}

/**
 * The chain's side of Chats: readers' sessions on the chain `chain()` (the terminal's current
 * one, which a restart replaces), for the chat model `info` (chat-info at readers' context
 * length). `enc` is the model's tokenizer (model-client Encoder). `file` keeps the sessions'
 * addresses (null: none kept). `Session`: StorySession, or lane.cjs LaneSession on a chain with
 * the model lane. `modelAt(info, program, address)`: model-client ChatModel.at. `system`: the message every conversation starts from (the model family's
 * own, from SYSTEMS, unless given). `llm`: the Llm readers' sessions are made with, and owned
 * by its payer (the chain's own unless given). Kept sessions another key owns are let go. Call
 * `init()` before use.
 */
function chainBackend({ chain, llm = () => chain().llm, info, enc, file = null, sampling = { temp: 0.7, minP: 0.1, repeat: 1.15, repeatWindow: 64 }, name = info.name, Session, modelAt, address = () => chain().model.address, system = systemFor(info.name) }) {
  if (!Session || !modelAt) throw new Error("chats: the chain's side needs Session and modelAt");
  const vocab = info.vocab.map((b) => Buffer.from(b));
  // The model's chat format (`neuron-llm chat-info`): what follows BOS, and how a reply opens.
  const [first, replyOpen] = [info.chat_first ?? "system\n", info.chat_reply ?? ""];
  let model = null; // ChatModel for readers' sessions on the current chain
  let modelOn = null;
  const genesis = () => chain().node.genesis.genesis_blockhash;
  const modelNow = async () => {
    const g = genesis();
    if (modelOn !== g) {
      model = await modelAt(info, chain().model.program, address());
      modelOn = g;
    }
    return model;
  };
  // Each slot's session: { genesis, session } where it has one.
  const handles = new Map();
  const save = () => {
    if (!file) return;
    const sessions = [...handles.entries()].filter(([, h]) => h.genesis === genesis()).map(([i, h]) => [i, h.session.session.toBase58()]);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ genesis: genesis(), maxSeq: info.max_seq, owner: owner(), sessions }));
    fs.renameSync(tmp, file);
  };
  const handle = (slot) => {
    const h = handles.get(slot.i);
    return h && h.genesis === genesis() ? h : null;
  };
  const owner = () => llm().payer.publicKey.toBase58();
  const seed = () => crypto.randomBytes(6).readUIntLE(0, 6);
  const b = {
    model: { name },
    lane: Session.onLane === true,
    maxSeq: info.max_seq,
    vocabSize: info.vocab.length,
    bos: info.bos,
    systemIds: null,
    /** Reattaches the sessions a run before this one made on the same chain. */
    async init() {
      b.systemIds = [info.bos, ...(await enc.encode(`${first}${system}`))];
      if (!file || !fs.existsSync(file)) return;
      let kept;
      try {
        kept = JSON.parse(fs.readFileSync(file, "utf8"));
      } catch (_) {
        return;
      }
      // A file from before owners were kept was always the chain's own payer's.
      const keptOwner = kept.owner ?? chain().llm.payer.publicKey.toBase58();
      if (kept.genesis !== genesis() || kept.maxSeq !== info.max_seq || keptOwner !== owner()) return;
      const m = await modelNow();
      for (const [i, address] of kept.sessions || []) {
        const session = await Session.attach(llm(), m, new PublicKey(address));
        try {
          await session.read();
          handles.set(i, { genesis: genesis(), session });
        } catch (_) {
          // gone (its account was closed): a new one is made when it's needed
        }
      }
    },
    piece: (t) => vocab[t] || Buffer.alloc(0),
    turnIds: (text) => enc.encode(`<|im_end|>\n<|im_start|>user\n${text}<|im_end|>\n<|im_start|>assistant\n${replyOpen}`),
    made: (slot) => !!handle(slot),
    holds: (slot) => !!handle(slot),
    forget(slot) {
      handles.delete(slot.i);
      save();
    },
    /** Starts `slot`'s session from `prompt` (making the session first if it has none). */
    async start(slot, prompt, maxNew) {
      const m = await modelNow();
      let h = handle(slot);
      const s = { ...sampling, seed: seed() };
      if (!h) {
        const session = await Session.create(llm(), m, { prompt, maxNew, sampling: s });
        h = { genesis: genesis(), session };
        handles.set(slot.i, h);
        save();
      } else {
        await h.session.restart({ prompt, maxNew, sampling: s });
      }
      return { session: h.session.session.toBase58(), tx: h.session.lastTx };
    },
    async append(slot, ids, maxNew) {
      const h = handle(slot);
      if (!h) throw new Error("chats: append to a session that isn't there");
      const tx = await h.session.append(ids, maxNew);
      return { session: h.session.session.toBase58(), tx };
    },
    async run(slot, callbacks) {
      const h = handle(slot);
      if (!h) throw new Error("chats: run a session that isn't there");
      return h.session.run({ ...callbacks, timeoutMs: 300_000 });
    },
  };
  return b;
}

module.exports = { Chats, ChatRooms, ChatError, chainBackend, cleanMessage, LIMITS, SYSTEM, systemFor };
