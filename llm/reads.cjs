// What the public /rpc window (llm/terminal.cjs) remembers of the chain's answers.
//
// The chain's node answers a read only between two of the model's Steps, so each one waits up
// to two seconds, and the explorer's overview makes a handful of them one after another. The
// answers passed on are the node's own, unchanged; this only saves asking twice:
//
//   - What can't change is kept: a block, a transaction, and the model's accounts, which are
//     locked. The least used go first once KEEP_BYTES are held.
//   - What the overview asks for is read here every couple of seconds (warm), so it's ready
//     before anyone asks. Such an answer is at most HOLD_MS old; past that the node is asked.
//   - Anything else is kept for a second, and readers who ask for the same thing at the same
//     moment share one read.
//
// Errors are never kept. A node that restarts may go back to its last snapshot and write other
// blocks under the same numbers, so a new node starts with nothing remembered.
"use strict";

const MOMENT_MS = 1_000;
const HOLD_MS = 10_000;
const WARM_EVERY_MS = 2_000;
const KEEP_BYTES = 24 * 1024 * 1024;
const KEEP_EACH = 2 * 1024 * 1024; // one answer bigger than this isn't kept
const BATCH = 25;

// The explorer's overview, as it asks (site/explorer/explorer.js: readLive, recentBlocks,
// nowWriting, storyText and turnPhases). An answer is found by its exact parameters, so a
// change there needs the same change here; reads.test.cjs compares the two.
const OVERVIEW = {
  blocks: 60,
  slot: { commitment: "confirmed" },
  head: { encoding: "base64", dataSlice: { offset: 0, length: 96 + 32 * 63 + 64 } },
  owner: { encoding: "base64", dataSlice: { offset: 0, length: 32 } },
  newest: { limit: 1 },
  light: { transactionDetails: "signatures", rewards: false, maxSupportedTransactionVersion: 1 },
  full: { encoding: "json", transactionDetails: "full", rewards: false, maxSupportedTransactionVersion: 1 },
};
const align8 = (n) => (n + 7) & ~7;

// An account that pays no rent says so with the largest number there is, which JavaScript rounds
// up to one that no longer fits; a Rust client then can't read the account at all.
const ROUNDED = `"rentEpoch":${JSON.stringify(Number(2n ** 64n - 1n))}`;
const WHOLE = `"rentEpoch":${2n ** 64n - 1n}`;

class Reads {
  /** `ask(calls)`: JSON-RPC calls to the node, its answers in the calls' order.
   *  `node()`: the node being read, compared by identity. `info()`: what /rpc/info says. */
  constructor({ ask, node, info, now = Date.now }) {
    Object.assign(this, { ask, nodeOf: node, info, now });
    this.node = null;
    this.hits = 0;
    this.misses = 0;
    this.clear();
  }
  clear() {
    this.kept = new Map(); // key -> { json, until }, the least recently used first
    this.bytes = 0;
    this.asking = new Map(); // key -> the read already on its way
    this.turn = null; // the line whose blocks were read last
    this.warmedAt = 0;
    this.width = null; // of the model's state, from its head
  }
  /** Forgets everything when the node isn't the one it was. */
  check() {
    const node = this.nodeOf();
    if (node === this.node) return;
    this.node = node;
    this.clear();
  }

  static key(method, params) {
    return `${method} ${JSON.stringify(params ?? [])}`;
  }
  /** How long an answer is true for: for good, or a moment. */
  lasting(method, params) {
    if (method === "getBlock" || method === "getTransaction" || method === "getGenesisHash") return true;
    if (method !== "getAccountInfo" && method !== "getMultipleAccounts") return false;
    const info = this.info();
    const locked = new Set([info.model, ...(info.parts || [])]);
    const of = [].concat(params?.[0] ?? []);
    return of.length > 0 && of.every((a) => locked.has(a));
  }
  get(key) {
    const e = this.kept.get(key);
    if (!e) return null;
    if (e.until <= this.now()) {
      this.drop(key);
      return null;
    }
    this.kept.delete(key); // to the end: the most recently used
    this.kept.set(key, e);
    return e.json;
  }
  /** What a reader's calls cost of their allowance: one each, or a fifth for what is held. */
  cost(calls) {
    this.check();
    const held = calls.filter(([method, params]) => {
      const e = this.kept.get(Reads.key(method, params));
      return e && e.until > this.now();
    }).length;
    return calls.length - held + Math.ceil(held / 5);
  }
  drop(key) {
    const e = this.kept.get(key);
    if (!e) return;
    this.kept.delete(key);
    this.bytes -= key.length + e.json.length;
  }
  put(key, json, until) {
    this.drop(key);
    if (key.length + json.length > KEEP_EACH) return;
    this.kept.set(key, { json, until });
    this.bytes += key.length + json.length;
    for (const k of this.kept.keys()) {
      if (this.bytes <= KEEP_BYTES) break;
      this.drop(k);
    }
  }

  /** Asks the node and gives back, for each call, `{ json }` (the result, as JSON) or
   *  `{ error }`. Rejects when the node doesn't answer. */
  async fetch(calls) {
    const got = await this.ask(calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params })));
    return calls.map((_, i) => {
      const r = got[i];
      return !r ? { error: { code: -32603, message: "No answer" } } : r.error ? { error: r.error } : { json: JSON.stringify(r.result ?? null).replaceAll(ROUNDED, WHOLE) };
    });
  }

  /** The answers to a reader's calls ([method, params]), from memory where they're there. */
  async answer(calls) {
    this.check();
    const node = this.node;
    const missing = [];
    const out = calls.map(([method, params]) => {
      const key = Reads.key(method, params);
      const json = this.get(key);
      if (json !== null) {
        this.hits += 1;
        return { json };
      }
      const asked = this.asking.get(key);
      if (asked) {
        this.hits += 1;
        return asked;
      }
      this.misses += 1;
      let settle;
      const on = new Promise((resolve, reject) => { settle = { resolve, reject }; });
      on.catch(() => {}); // whoever waits for it hears of it
      this.asking.set(key, on);
      missing.push({ method, params, key, on, ...settle });
      return on;
    });
    if (missing.length) {
      this.fetch(missing.map((m) => [m.method, m.params])).then(
        (got) => got.forEach((r, i) => {
          const m = missing[i];
          if (this.node === node && r.json && r.json !== "null") this.put(m.key, r.json, this.lasting(m.method, m.params) ? Infinity : this.now() + MOMENT_MS);
          m.resolve(r);
        }),
        (e) => missing.forEach((m) => m.reject(e))
      ).finally(() => missing.forEach((m) => { if (this.asking.get(m.key) === m.on) this.asking.delete(m.key); }));
    }
    return Promise.all(out);
  }

  /** Reads what the explorer's overview asks for, and puts it in place all at once at the end:
   *  a reader who is told of a block finds that block here. */
  async warm() {
    this.check();
    const node = this.node;
    const until = this.now() + HOLD_MS;
    const info = this.info();
    const sessions = info.cast.map((c) => c.session);
    const ready = []; // [key, json, until when]
    const read = async (calls, until) => {
      const some = [];
      for (let i = 0; i < calls.length; i += BATCH) some.push(this.fetch(calls.slice(i, i + BATCH)));
      const got = (await Promise.all(some)).flat();
      if (this.node !== node || this.nodeOf() !== node) throw new Error("the node restarted");
      got.forEach((r, i) => { if (r.json && r.json !== "null") ready.push([Reads.key(...calls[i]), r.json, until]); });
      return got.map((r) => r.json ?? "null");
    };
    /** Blocks not held yet, for good. Whether every one of them is here now. */
    const blocks = async (a, b, how) => {
      const calls = [];
      for (let s = a; s <= b; s++) if (!this.kept.has(Reads.key("getBlock", [s, how]))) calls.push(["getBlock", [s, how]]);
      return (await read(calls, Infinity)).every((json) => json !== "null");
    };
    const [slot, heads] = (await read([
      ["getSlot", [OVERVIEW.slot]],
      ["getMultipleAccounts", [sessions, OVERVIEW.head]],
      ...[...new Set(sessions)].map((s) => ["getSignaturesForAddress", [s, OVERVIEW.newest]]),
      ["getAccountInfo", [sessions[0], OVERVIEW.owner]],
    ], until)).slice(0, 2).map((json) => JSON.parse(json));
    if (slot === null) return;
    const from = Math.max(0, slot - OVERVIEW.blocks + 1);
    const text = await this.textOf(info, sessions, heads);
    // The blocks of the newest line, once. On a chain with the model lane the overview asks for
    // other blocks, and those answers come fast: no Steps run there.
    const last = info.turns[0];
    const turn = last && last.slots && !info.lane ? `${last.slots}` : null;
    // Asked for together, so the node answers them in one pause between Steps.
    const [, , line] = await Promise.all([
      read([["getBlocks", [from, slot]], ...(text ? [text] : [])], until),
      blocks(from, slot, OVERVIEW.light),
      turn && turn !== this.turn ? blocks(...last.slots, OVERVIEW.full) : false,
    ]);
    if (line) this.turn = turn;
    for (const r of ready) this.put(...r);
    this.warmedAt = this.now();
  }
  /** The read of the words in the story's session so far: as long as the session's head says,
   *  after a state as wide as the model (its head says how wide). */
  async textOf(info, sessions, heads) {
    const raw = heads?.value?.[0]?.data?.[0];
    if (!raw || info.lane || new Set(sessions).size > 1) return null;
    if (!this.width) {
      const [r] = await this.answer([["getAccountInfo", [info.model, OVERVIEW.head]]]);
      const model = r.json && Buffer.from(JSON.parse(r.json).value.data[0], "base64");
      if (!model) return null;
      this.width = model.readUInt32LE(96 + 32 * (Math.max(1, model.readUInt32LE(12)) - 1) + 4);
    }
    const head = Buffer.from(raw, "base64");
    if (head.length < 64) return null;
    return ["getAccountInfo", [sessions[0], { encoding: "base64", dataSlice: { offset: 32 + align8(96 + this.width * 4), length: head.readUInt32LE(32 + 16) * 2 } }]];
  }

  /** Keeps the overview ready from now on. A round that fails (the node is starting, or busy)
   *  is left out: readers then ask the node themselves, as they would without this. */
  start(every = WARM_EVERY_MS) {
    const round = async () => {
      await this.warm().catch(() => {});
      this.timer = setTimeout(round, every);
      this.timer.unref?.();
    };
    round();
    return this;
  }
  stats() {
    return { ready: this.warmedAt ? this.now() - this.warmedAt < HOLD_MS : false, hits: this.hits, misses: this.misses, kept: this.kept.size, megabytes: Math.round(this.bytes / 104857.6) / 10 };
  }
}

module.exports = { Reads, OVERVIEW, HOLD_MS, MOMENT_MS, KEEP_BYTES };
