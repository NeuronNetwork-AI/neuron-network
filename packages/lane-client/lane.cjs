// The model lane, from Node.js: conversations whose answers the node writes into blocks
// (apps/chain/README.md, "The model lane"; docs/model-lane.md).
//
//   LaneSession            a conversation, with the calls model-client's StorySession has (create,
//                          attach, restart, append, rewind, run, read, close, text), so the story
//                          and readers' terminals drive either one the same way
//   LaneEvents             one WebSocket to a node's laneSubscribe, shared by its conversations
//   instructions           Open, Add, Ask, Cancel, Rewind, Withdraw, Close
//
// On the Step path a turn is hundreds of transactions that the client plans and sends. Here it
// is one: Add puts the turn's words in the conversation and Ask asks for a reply, together. The
// node's engine writes the reply beside the block loop and puts it in a later block; until then
// laneSubscribe sends the words as they're written (not on chain yet). `run` passes those on and
// returns once the answer is in a block, read from the conversation itself.
//
// A conversation's sampling and seed are set when it opens, and its random state carries on
// from answer to answer: `restart` keeps them (it starts the words over, not the dice).
"use strict";

const { PublicKey, SystemProgram, TransactionInstruction } = require("@solana/web3.js");

const PROGRAM_ID = new PublicKey("NeuronLane111111111111111111111111111111111");
// As a session's `done` (model-client DONE), so a caller reads either the same way.
const DONE = { running: 0, ended: 1, full: 2, limit: 3 };
const ENDED = { turn: DONE.ended, full: DONE.full, limit: DONE.limit };
// No more than this for an Ask's fee: the price is the chain's, and the conversation pays.
const MAX_FEE = 0xffff_ffff_ffff_ffffn;
// How often a running turn reads the conversation when no event has said the answer landed.
const POLL_MS = 500;

const u32 = (v) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0);
  return b;
};
const u64 = (v) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(v));
  return b;
};

/** Where `owner`'s conversation `id` is. */
function conversationAddress(owner, id) {
  return PublicKey.findProgramAddressSync([Buffer.from("conversation"), owner.toBuffer(), u64(id)], PROGRAM_ID)[0];
}

/** Where a model's terms (its prices, context, vocabulary) are. */
function modelTermsAddress(model) {
  return PublicKey.findProgramAddressSync([Buffer.from("model"), model.toBuffer()], PROGRAM_ID)[0];
}

/** Where the chain's levels account is: an Open that names a level carries it. */
function levelsAddress() {
  return PublicKey.findProgramAddressSync([Buffer.from("levels")], PROGRAM_ID)[0];
}

/** A level is 0 (a secret share of the answers is checked again) or 1 (every one is). */
function checkedLevel(level) {
  if (level === undefined || level === null) return null;
  if (level !== 0 && level !== 1) throw new Error(`level is 0 or 1, not ${level}`);
  return level;
}

/** Sampling as a session takes it ({ temp, minP, repeat, repeatWindow }), in the lane's 16.16. */
function samplingQ16(s = {}) {
  return {
    temp: Math.round((s.temp ?? 1) * 65536),
    minP: Math.round((s.minP ?? 0.1) * 65536),
    // The repetition penalty (1.0 or less: none) and how many recent positions it covers.
    repeat: s.repeat > 1 ? Math.round(s.repeat * 65536) : 0,
    repeatWindow: s.repeat > 1 ? (s.repeatWindow ?? 64) : 0,
  };
}

const instructions = {
  open(owner, model, id, capacity, sampling, seed, level = null) {
    const q = samplingQ16(sampling);
    level = checkedLevel(level);
    const keys = [
      { pubkey: conversationAddress(owner, id), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: modelTermsAddress(model), isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ];
    if (level !== null) keys.push({ pubkey: levelsAddress(), isSigner: false, isWritable: false });
    const data = [Buffer.from([0]), u64(id), u32(capacity), u32(q.temp), u32(q.minP), u32(q.repeat), u32(q.repeatWindow), u64(seed)];
    if (level !== null) data.push(Buffer.from([level]));
    return new TransactionInstruction({ programId: PROGRAM_ID, keys, data: Buffer.concat(data) });
  },
  add(owner, conversation, tokens) {
    return new TransactionInstruction({ programId: PROGRAM_ID, keys: own(owner, conversation, false), data: Buffer.concat([Buffer.from([1]), ...tokens.map(u32)]) });
  },
  ask(owner, conversation, model, maxNew, maxFee = MAX_FEE) {
    return new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [...own(owner, conversation, true), { pubkey: modelTermsAddress(model), isSigner: false, isWritable: false }, { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }],
      data: Buffer.concat([Buffer.from([2]), u32(maxNew), u64(maxFee)]),
    });
  },
  cancel: (owner, conversation) => new TransactionInstruction({ programId: PROGRAM_ID, keys: own(owner, conversation, false), data: Buffer.from([3]) }),
  rewind: (owner, conversation, keep) => new TransactionInstruction({ programId: PROGRAM_ID, keys: own(owner, conversation, false), data: Buffer.concat([Buffer.from([4]), u32(keep)]) }),
  withdraw: (owner, conversation, lamports) => new TransactionInstruction({ programId: PROGRAM_ID, keys: own(owner, conversation, true), data: Buffer.concat([Buffer.from([5]), u64(lamports)]) }),
  close: (owner, conversation) => new TransactionInstruction({ programId: PROGRAM_ID, keys: own(owner, conversation, true), data: Buffer.from([6]) }),
};

function own(owner, conversation, ownerWritable) {
  return [
    { pubkey: conversation, isSigner: false, isWritable: true },
    { pubkey: owner, isSigner: true, isWritable: ownerWritable },
  ];
}

/**
 * A node's laneSubscribe, on its PubSub port (the RPC's port + 1, as web3.js reckons it). One
 * WebSocket for all of a client's conversations; if it drops, it opens again and subscribes
 * again. Events only carry words early: whatever is missed while it's down, the conversation
 * has once the answer lands.
 */
class LaneEvents {
  static for(connection) {
    const url = connection._rpcWsEndpoint || wsUrl(connection.rpcEndpoint);
    if (!LaneEvents.open.has(url)) LaneEvents.open.set(url, new LaneEvents(url));
    return LaneEvents.open.get(url);
  }

  constructor(url) {
    this.url = url;
    this.ws = null;
    this.ready = null;
    this.next = 1;
    this.calls = new Map(); // request id -> resolve
    this.handlers = new Map(); // conversation -> Set of handlers
    this.subs = new Map(); // subscription id -> conversation
    this.closed = false;
  }

  connect() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.onopen = () => resolve(ws);
      ws.onerror = () => reject(new Error(`lane: no WebSocket at ${this.url}`));
      ws.onmessage = (m) => this.receive(String(m.data));
      ws.onclose = () => {
        this.ws = null;
        this.ready = null;
        this.subs.clear();
        for (const [, done] of this.calls) done(null);
        this.calls.clear();
        // Subscribed again a moment later, if anyone still listens.
        if (!this.closed && this.handlers.size) setTimeout(() => this.resubscribe().catch(() => {}), 500).unref();
      };
    });
    this.ready.catch(() => (this.ready = null));
    return this.ready;
  }

  receive(text) {
    let m;
    try {
      m = JSON.parse(text);
    } catch (_) {
      return;
    }
    if (m.id !== undefined && this.calls.has(m.id)) {
      const done = this.calls.get(m.id);
      this.calls.delete(m.id);
      done(m.result === undefined ? null : m.result);
      return;
    }
    if (m.method !== "laneNotification" || !m.params) return;
    const conversation = this.subs.get(m.params.subscription);
    const handlers = conversation && this.handlers.get(conversation);
    if (handlers) for (const h of handlers) h(m.params.result.value);
  }

  async call(method, params) {
    const ws = await this.connect();
    const id = this.next++;
    return new Promise((resolve) => {
      this.calls.set(id, resolve);
      ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    });
  }

  async subscribeOnce(conversation) {
    const id = await this.call("laneSubscribe", [conversation]);
    if (id === null) throw new Error(`lane: ${this.url} didn't take laneSubscribe (a chain without the model lane?)`);
    this.subs.set(id, conversation);
  }

  async resubscribe() {
    for (const conversation of this.handlers.keys()) await this.subscribeOnce(conversation);
  }

  /** Calls `handler(value)` with each of `conversation`'s events; returns a function that stops it. */
  async subscribe(conversation, handler) {
    const key = conversation.toBase58();
    let set = this.handlers.get(key);
    if (!set) {
      set = new Set();
      this.handlers.set(key, set);
      await this.subscribeOnce(key);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  close() {
    this.closed = true;
    LaneEvents.open.delete(this.url);
    if (this.ws) this.ws.close();
  }
}
LaneEvents.open = new Map();

function wsUrl(http) {
  const u = new URL(http);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  if (u.port) u.port = String(Number(u.port) + 1);
  return u.toString();
}

class LaneSession {
  /**
   * Opens a conversation of the payer's for `model` and asks it about `prompt` (token ids, BOS
   * first): Open, Add and Ask in one transaction. `model` is a model-client ChatModel (or anything
   * with `address`, `info.max_seq` and `vocab`). `capacity`: the words it may hold (the model's
   * `max_seq` by default). `id` picks which of the payer's conversations it is (any u64).
   */
  static async create(llm, model, { prompt, maxNew, sampling = {}, cosigners = [], capacity = model.info.max_seq, id = null, level = null }) {
    const owner = llm.payer.publicKey;
    id = id === null ? BigInt.asUintN(64, BigInt(`0x${require("crypto").randomBytes(8).toString("hex")}`)) : BigInt(id);
    const s = new LaneSession(llm, model, conversationAddress(owner, id));
    s.capacity = capacity;
    await s.listen();
    const seed = sampling.seed ?? 1;
    await s.ask([instructions.open(owner, model.address, id, capacity, sampling, seed, level), instructions.add(owner, s.session, prompt)], prompt.length, maxNew, cosigners);
    return s;
  }

  /** The conversation at `address` (the payer's). */
  static async attach(llm, model, address) {
    const s = new LaneSession(llm, model, address);
    await s.listen();
    return s;
  }

  constructor(llm, model, conversation) {
    this.llm = llm;
    this.model = model;
    this.session = conversation; // the name StorySession uses, so callers read either alike
    this.capacity = null;
    this.asked = null; // the request: where its reply starts, the Ask's transaction and slot
    this.lastTx = null;
    this.heard = []; // events of this conversation not taken by `run` yet
    this.wake = null;
  }

  get owner() {
    return this.llm.payer.publicKey;
  }

  async listen() {
    if (this.stop) return;
    this.stop = await LaneEvents.for(this.llm.connection).subscribe(this.session, (ev) => {
      this.heard.push(ev);
      if (this.heard.length > 50_000) this.heard.splice(0, this.heard.length - 10_000);
      if (this.wake) this.wake();
    });
  }

  /** Sends `ixs` and then an Ask, in one transaction. `held`: the conversation's words after
   *  `ixs`, where the reply will start. The Ask asks for `maxNew` words, or what room is left. */
  async ask(ixs, held, maxNew, cosigners) {
    const room = (this.capacity ?? (await this.read()).maxSeq) - held;
    if (room <= 0) throw new Error(`lane: the conversation is full (${held} of ${this.capacity} words)`);
    ixs.push(instructions.ask(this.owner, this.session, this.model.address, Math.min(maxNew, room)));
    this.heard.length = 0;
    const [sig] = await this.llm.sendAll([() => [ixs, cosigners]], "ask");
    const status = (await this.llm.connection.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
    let slot = status ? status.slot : null;
    if (slot === null) {
      // Landed (sendAll saw it), but its status has gone: the conversation says which request.
      const st = await this.read();
      slot = st.waiting && st.request ? st.request.slot : st.lastAnswerSlot;
    }
    this.asked = { from: held, tx: sig, slot };
    this.lastTx = sig;
    return sig;
  }

  /** Starts the conversation over from `prompt` (BOS first), whatever it held, and asks. A
   *  request still waiting is cancelled first. Sampling stays as it opened. */
  async restart({ prompt, maxNew, cosigners = [] }) {
    const st = await this.read();
    const ixs = [];
    if (st.waiting) ixs.push(instructions.cancel(this.owner, this.session));
    ixs.push(instructions.rewind(this.owner, this.session, 0), instructions.add(this.owner, this.session, prompt));
    return this.ask(ixs, prompt.length, maxNew, cosigners);
  }

  /** Adds `tokens` after the last answer and asks for up to `maxNew` more. */
  async append(tokens, maxNew, cosigners = []) {
    const st = await this.read();
    if (st.waiting) throw new Error("lane: the conversation is still waiting on an answer");
    return this.ask([instructions.add(this.owner, this.session, tokens)], st.tokens.length + tokens.length, maxNew, cosigners);
  }

  /** Keeps the conversation's first `n` words. */
  async rewind(n) {
    const [sig] = await this.llm.sendAll([() => [[instructions.rewind(this.owner, this.session, n)], []]], "rewind");
    return sig;
  }

  /** Closes the conversation: its rent, balance and any fee held go back to the payer. */
  async close() {
    if (this.stop) this.stop();
    [this.closeTx] = await this.llm.sendAll([() => [[instructions.close(this.owner, this.session)], []]], "close conversation");
  }

  /** The conversation as a session reads (`tokens`, `nPrompt`, `done`, `maxSeq`), and as the
   *  lane has it (`waiting`, `request`, `lastAnswerSlot`, `balance`). Throws if there is none. */
  async read() {
    const { value: c } = await rpc(this.llm.connection, "getConversation", [this.session.toBase58()]);
    if (!c) throw new Error(`lane: no conversation at ${this.session.toBase58()}`);
    this.capacity = c.capacity;
    const waiting = c.status === "waiting";
    const answered = this.asked && this.asked.slot !== null && c.lastAnswerSlot >= this.asked.slot;
    return {
      tokens: c.tokens,
      nPrompt: !waiting && answered ? this.asked.from : c.tokens.length,
      done: waiting ? DONE.running : ENDED[c.lastEnded] ?? DONE.ended,
      maxSeq: c.capacity,
      waiting,
      request: c.request,
      lastAnswerSlot: c.lastAnswerSlot,
      balance: c.balance,
      lamports: c.lamports,
    };
  }

  /**
   * Waits for the answer to the last Ask, passing its words to `onTokens` as the node writes
   * them (each word once, in order). Returns as StorySession's does: the reply's tokens, how it
   * ended, the transactions sent for it (the one Ask) and the blocks from the Ask to the answer,
   * and how many of its words came early, as they were written (`early`).
   * A request that expired, or was cancelled, throws.
   */
  async run({ onTokens, onProgress, timeoutMs = 900_000 } = {}) {
    const t0 = Date.now();
    let st = await this.read();
    if (!this.asked || (st.waiting && st.request && st.request.slot !== this.asked.slot)) {
      // Attached to a conversation already waiting (a restart): its request is the one to wait for.
      if (!st.waiting) throw new Error("lane: nothing asked");
      this.asked = { from: st.tokens.length, tx: null, slot: st.request.slot };
    }
    const { from, slot } = this.asked;
    let seen = 0;
    const pass = (tokens) => {
      if (tokens.length && onTokens) onTokens(tokens);
      seen += tokens.length;
    };
    // The conversation is read again when an event says the request is over, and every
    // POLL_MS in case the events stopped coming.
    let check = !st.waiting;
    while (true) {
      // Words as they're written: only the next one in order (a node that started again writes
      // the reply from its first word again).
      for (const ev of this.heard.splice(0)) {
        if (ev.requestSlot !== slot) continue;
        if (ev.kind === "token" && ev.index === seen) pass([ev.token]);
        else if (ev.kind === "answer" || ev.kind === "expired") check = true;
      }
      if (onProgress) onProgress({ sent: 1, writing: seen > 0 });
      if (check) {
        st = await this.read();
        if (!st.waiting) break;
        check = false;
      }
      if (Date.now() - t0 > timeoutMs) throw new Error("lane: the answer timed out");
      let timer;
      check = await new Promise((resolve) => {
        this.wake = () => resolve(false);
        timer = setTimeout(() => resolve(true), POLL_MS);
      });
      clearTimeout(timer);
      this.wake = null;
    }
    if (!(st.lastAnswerSlot >= slot) || st.tokens.length < from) throw new Error("lane: the request ended without an answer (it expired or was cancelled)");
    const tokens = st.tokens.slice(from);
    // What the events didn't bring.
    const early = seen;
    if (tokens.length > seen) pass(tokens.slice(seen));
    return { tokens, nTokens: st.tokens.length, done: st.done, sent: 1, replans: 0, slots: [slot, st.lastAnswerSlot], ms: Date.now() - t0, early };
  }

  /** Text of `tokens`. */
  text(tokens) {
    return Buffer.concat(tokens.map((t) => this.model.vocab[t] || Buffer.alloc(0))).toString("utf8");
  }
}

async function rpc(connection, method, params) {
  const res = await fetch(connection.rpcEndpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

// What chain-sessions.ts and server.cjs check to tell a lane conversation from a Step session.
LaneSession.onLane = true;

module.exports = { LaneSession, LaneEvents, instructions, conversationAddress, modelTermsAddress, levelsAddress, PROGRAM_ID, DONE, rpc };
