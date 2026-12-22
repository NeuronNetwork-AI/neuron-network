// Operators' reports.
//
// An operator runs a copy of the chain on their own computer (`neuron-node follow`, rollup/node/src/follow.rs):
// it gets every block the chain makes, runs it again on its own machine and stops if the result
// differs. Every so often it signs a short report with its own key: the newest block it reached,
// that block's blockhash and state root, where it started and how many blocks it has run again.
// The terminal checks the signature, compares the block with its own, and adds the report to a
// log beside the story (terminal.cjs), which anyone can read.
//
// What a report proves: that the holder of the key said so, when. It doesn't prove the blocks
// were run again. The blockhash and state root of a block are public as soon as the block is,
// so an operator that copied them would send the same report. A report that disagrees is the
// one that can't be copied from here.
//
// On a chain with the model lane, a report is version 3 and also says how many of the model's
// answers the operator saw and how many it ran again, and from which block (`answers`), or that
// it took them as recorded (`--check-answers none`). Version 4 is an operator whose machine had no
// room to run some models: it counts their answers apart (`answers.taken`), so `seen` and `run`
// are of the models it runs, and names the models it takes as recorded now (`answers.recorded`).
// Version 2, which said only whether it ran every one, is still read. That
// too is the operator's word.
//
// Nothing here can check a report that says a block differs, or one that names a block that
// isn't ours: a key can send either on purpose. So a new key goes on the list only once three of
// its reports have matched our blocks, at least 15 minutes from the first to the last (an
// operator reports every ten minutes, so about 20 minutes after it catches up), and the page
// marks a result that differs as the operator's word, not confirmed. Every report is in the log
// from the first, listed or not. Reports from all keys together are capped by the hour.
//
// Other operators can still weigh a block one of them says differs. A listed operator whose
// reports matched ours past that block ran it and got our result; one that says the same block
// differs got something else too. When only one says it differs and others got ours, that one is
// the odd one out for the block, and after a few such blocks (`oddAfter`) it is taken off the
// list. When others say the same block differs, nobody is marked: that is a real disagreement.
// When no other listed operator reported the block, the result stays not confirmed. Only listed
// operators count as others here, so new keys can't mark one or shield one.
//
// A line of the log carries the report as it was signed and the signature, so the line can be
// checked by anyone with nothing but the line.

const crypto = require("crypto");
const { walletBytes, verifySignature } = require("../apps/terminal/signatures/index.cjs");

const HEADING = "Neuron Network: an operator's report";
const MESSAGE_MAX = 4096;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const HEX32 = /^[0-9a-f]{64}$/;
const RECORDED_MAX = 16; // models a report may name as taken as recorded

/** Something wrong with a report, worded for the operator. */
class OperatorError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    this.status = extra.status || 400;
    if (extra.retryIn) this.retryIn = extra.retryIn;
  }
}

const count = (n) => Number.isSafeInteger(n) && n >= 0;

/** A report's `answers`, by its version. */
function answersOk(r) {
  return r.v === 2 ? keptAnswersOk(r) : countedAnswersOk(r);
}

/** A version 3 or 4 report's `answers`: how many answers the operator saw after `from`, and how
 *  many it ran again. Taking them as recorded is `none`, which ran none and has no `from`.
 *  Version 4 is an operator that took some models' answers as recorded for want of room: it
 *  counts those answers apart (`taken`, not in `seen`) and names the models it takes as
 *  recorded now (`recorded`, left out when none). */
function countedAnswersOk(r) {
  const a = r.answers;
  if (!a || typeof a !== "object" || Array.isArray(a)) return false;
  const fields = r.v === 4 ? ["mode", "from", "seen", "run", "taken", "recorded"] : ["mode", "from", "seen", "run"];
  if (Object.keys(a).some((k) => !fields.includes(k))) return false;
  if (!count(a.seen) || !count(a.run) || a.run > a.seen) return false;
  if (r.v === 4 && (!count(a.taken) || (a.recorded !== undefined && !recordedOk(a.recorded)))) return false;
  if (a.mode === "none") return r.v === 3 && a.from === undefined && a.run === 0;
  if (a.mode !== "all" && a.mode !== "picked") return false;
  if (a.mode === "all" && a.run !== a.seen) return false;
  return count(a.from) && a.from >= r.from;
}

/** The models a version 4 report names, when it names any: at least one, each once. */
function recordedOk(list) {
  if (!Array.isArray(list) || list.length === 0 || list.length > RECORDED_MAX) return false;
  return list.every((m) => typeof m === "string" && BASE58.test(m)) && new Set(list).size === list.length;
}

/** Version 2 `answers`: run again from a block no earlier than where the operator started, or
 *  taken as recorded. */
function keptAnswersOk(r) {
  const a = r.answers;
  if (!a || typeof a !== "object" || Array.isArray(a) || typeof a.checked !== "boolean") return false;
  if (Object.keys(a).some((k) => k !== "checked" && k !== "from")) return false;
  return a.checked ? count(a.from) && a.from >= r.from : a.from === undefined;
}

/** The report inside a signed message, or null if the message isn't one. */
function parseReport(message) {
  if (typeof message !== "string" || message.length > MESSAGE_MAX || !message.startsWith(`${HEADING}\n`)) return null;
  let r;
  try {
    r = JSON.parse(message.slice(HEADING.length + 1));
  } catch (_) {
    return null;
  }
  if (!r || typeof r !== "object" || Array.isArray(r) || ![1, 2, 3, 4].includes(r.v)) return null;
  if (!BASE58.test(r.genesis) || !walletBytes(r.key) || !BASE58.test(r.blockhash) || !HEX32.test(r.stateRoot)) return null;
  if (![r.slot, r.since, r.from, r.checked, r.at].every(count)) return null;
  // It has run again every block after the one it started from, and no others.
  if (r.from > r.slot || r.checked !== r.slot - r.from) return null;
  if (r.solana !== undefined && !(count(r.solana) && r.solana <= r.slot)) return null;
  if (typeof r.software !== "string" || r.software.length > 64) return null;
  // Versions 2 to 4, and only they, say what was done with the model's answers.
  if (r.v === 1 ? r.answers !== undefined : !answersOk(r)) return null;
  if (r.disagrees !== undefined) {
    const d = r.disagrees;
    if (!d || typeof d !== "object" || !count(d.slot) || !Array.isArray(d.details) || d.details.length > 8) return null;
    if (!d.details.every((s) => typeof s === "string" && s.length <= 1200)) return null;
  }
  return r;
}

const DEFAULT_LIMITS = {
  gapMs: 4 * 60_000, // the least time between two reports of one key (an operator sends one every ten minutes)
  freshMs: 10 * 60_000, // how old a report may be
  aheadMs: 2 * 60_000, // and how far ahead of our clock
  aheadSlots: 5, // how far past our tip a report's block may be (it can't be: this is slack for a read that lags)
  newKeysPerDay: 5, // keys one address on the network may bring in 24 hours
  maxKeys: 5000, // operators remembered
  activeMs: 30 * 60_000, // an operator is running if it reported this recently
  listMax: 500, // operators the page is given
  listAfter: 3, // reports that matched our blocks before a new key is listed
  listSpanMs: 15 * 60_000, // and how far apart the first and last of them must be
  perHour: 1200, // reports taken in an hour from all keys together
  oddAfter: 3, // blocks where an operator was the odd one out before it is taken off the list
  differsKept: 64, // blocks a key said differ that are remembered, the newest
};

const DAY = 24 * 3600_000;
const HOUR = 3600_000;

class Operators {
  /** `chain`: the chain's genesis blockhash. `tip`: async () => our newest slot. `block`: async
   *  (slot) => { blockhash, stateRoot } of our block there, or null if we no longer hold it. */
  constructor({ chain, tip, block, limits = {}, now = Date.now }) {
    this.chain = chain;
    this.tip = tip;
    this.block = block;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.now = now;
    this.byKey = new Map(); // key -> what the page shows for it
    this.seen = new Set(); // signatures taken, so one can't be sent twice
    this.newKeys = new Map(); // client -> when it brought its recent new keys
    this.busy = new Set(); // keys with a report being compared right now
    this.recent = []; // when the reports of about the last hour were taken, oldest first
  }

  /** Reports taken in the hour before `now`. */
  lastHour(now) {
    while (this.recent.length && now - this.recent[0] >= HOUR) this.recent.shift();
    return this.recent.length;
  }

  /** A report already in the log (when the terminal starts): `entry` as the log holds it. */
  addLogged(entry) {
    if (!entry || entry.type !== "report") return;
    const r = parseReport(entry.message);
    if (!r) return;
    this.seen.add(entry.signature);
    this.count(r, entry);
  }

  count(r, entry) {
    const at = Date.parse(entry.at);
    if (!this.recent.length || at >= this.recent[this.recent.length - 1]) this.recent.push(at);
    // A key that turns up on another chain starts over there.
    const old = this.byKey.get(r.key);
    const f = old && old.chain === r.genesis ? old : { key: r.key, first: entry.at, reports: 0, disagreed: 0, matched: 0, matchedFirst: null, listed: false, differs: [], ranFrom: null, ranTo: null };
    f.reports += 1;
    // Matched our block, and said nothing differs: what puts a new key on the list.
    if (entry.agrees === true && !r.disagrees) {
      f.matched += 1;
      if (f.matchedFirst === null) f.matchedFirst = at;
      if (f.matched >= this.limits.listAfter && at - f.matchedFirst >= this.limits.listSpanMs) f.listed = true;
      // It ran every block after `from` up to this one and got ours.
      f.ranFrom = f.ranFrom === null ? r.from : Math.min(f.ranFrom, r.from);
      f.ranTo = f.ranTo === null ? r.slot : Math.max(f.ranTo, r.slot);
    }
    const differs = r.disagrees ? r.disagrees.slot : entry.agrees === false ? r.slot : null;
    if (differs !== null && !f.differs.includes(differs)) {
      f.differs.push(differs);
      if (f.differs.length > this.limits.differsKept) f.differs.shift();
    }
    f.last = entry.at;
    f.slot = r.slot;
    f.from = r.from;
    f.since = r.since;
    f.checked = r.checked;
    f.solana = r.solana === undefined ? null : r.solana;
    f.software = r.software;
    f.answers = !r.answers
      ? null
      : r.v === 2
        ? { checked: r.answers.checked, from: r.answers.checked ? r.answers.from : null }
        : { mode: r.answers.mode, from: r.answers.from === undefined ? null : r.answers.from, seen: r.answers.seen, run: r.answers.run, taken: r.answers.taken || 0, recorded: r.answers.recorded || [] };
    f.agrees = entry.agrees;
    f.disagrees = r.disagrees ? r.disagrees.slot : null;
    if (r.disagrees || entry.agrees === false) f.disagreed += 1;
    f.chain = r.genesis;
    this.byKey.set(r.key, f);
  }

  /** A new chain: reports are for it from now on. What was said about the old one stays in
   *  the log and off the page. */
  reset(chain) {
    this.chain = chain;
  }

  /** A signed report. Checks it and compares its block with ours; returns it as the log keeps
   *  it. It counts once `taken` is told it's in the log. */
  async take({ message, signature }, client = "?") {
    const r = parseReport(message);
    if (!r) throw new OperatorError("report", "That isn't an operator's report.");
    if (r.genesis !== this.chain) throw new OperatorError("chain", "That report is for another chain than this one.");
    const now = this.now();
    if (!(r.at * 1000 >= now - this.limits.freshMs && r.at * 1000 <= now + this.limits.aheadMs)) throw new OperatorError("stale", "That report's time is too far from this clock's. Check the operator's clock.");
    if (!verifySignature(message, signature, r.key)) throw new OperatorError("signature", "The signature isn't the report's key's.");
    if (this.seen.has(signature)) throw new OperatorError("again", "That report was already sent.");

    const known = this.byKey.get(r.key);
    // An operator that has just found a block that differs says so at once.
    const news = Boolean(known && r.disagrees && known.disagrees === null);
    // So many reports an hour from all keys together, so that new keys can't fill the log; a
    // listed operator's news gets through anyway.
    if (!(news && known.listed) && this.lastHour(now) >= this.limits.perHour) {
      throw new OperatorError("hour", "This server has taken all the reports it takes in an hour. The next one will do.", { status: 429, retryIn: Math.ceil((this.recent[0] + HOUR - now) / 1000) });
    }
    if (known) {
      const wait = Date.parse(known.last) + this.limits.gapMs - now;
      if (wait > 0 && !news) throw new OperatorError("soon", "That key reported a moment ago.", { status: 429, retryIn: Math.ceil(wait / 1000) });
    } else {
      if (this.byKey.size >= this.limits.maxKeys) throw new OperatorError("full", "No new operators can be listed right now.", { status: 429 });
      const mine = (this.newKeys.get(client) || []).filter((t) => now - t < DAY);
      if (mine.length >= this.limits.newKeysPerDay) throw new OperatorError("rate", "That's a lot of new operators from one place today.", { status: 429 });
      this.newKeys.set(client, [...mine, now]);
      if (this.newKeys.size > 20000) for (const [c, ts] of this.newKeys) if (!ts.some((t) => now - t < DAY)) this.newKeys.delete(c);
    }

    // One report of a key at a time: comparing it waits on the chain, and a second one
    // arriving meanwhile would get past the checks above.
    if (this.busy.has(r.key)) throw new OperatorError("soon", "That key is reporting right now.", { status: 429, retryIn: 5 });
    this.busy.add(r.key);
    let agrees;
    try {
      const tip = await this.tip();
      if (r.slot > tip + this.limits.aheadSlots) throw new OperatorError("ahead", "That report's block is past this chain's newest block.");
      // Our block at that slot: the same, another, or one we no longer hold (null).
      const ours = r.slot <= tip ? await this.block(r.slot) : null;
      agrees = ours ? ours.blockhash === r.blockhash && ours.stateRoot === r.stateRoot : null;
    } finally {
      this.busy.delete(r.key);
    }
    return {
      type: "report",
      id: crypto.createHash("sha256").update(signature).digest("base64url").slice(0, 12),
      at: new Date(now).toISOString(),
      key: r.key,
      slot: r.slot,
      agrees,
      message,
      signature,
    };
  }

  /** The report `take` returned is in the log: count it. */
  taken(entry) {
    this.seen.add(entry.signature);
    if (this.seen.size > 40000) this.seen = new Set([...this.seen].slice(-20000));
    this.count(parseReport(entry.message), entry);
  }

  /** What the other listed operators make of block `slot`, which `f` says differs: `shared`
   *  when another says it differs too, `odd` when none does and `agree` of them got ours there,
   *  `alone` when no other reported it. */
  verdict(f, slot) {
    let agree = 0;
    for (const g of this.byKey.values()) {
      if (g === f || g.chain !== this.chain || !g.listed) continue;
      if (g.differs.includes(slot)) return { slot, kind: "shared" };
      if (g.ranTo !== null && g.ranFrom < slot && slot <= g.ranTo) agree += 1;
    }
    return agree ? { slot, kind: "odd", agree } : { slot, kind: "alone" };
  }

  /** The blocks where `f` was the odd one out, oldest first. */
  oddBlocks(f) {
    return f.differs.filter((slot) => this.verdict(f, slot).kind === "odd");
  }

  /** On this chain's list: its reports have matched our blocks for long enough, and it hasn't
   *  been the odd one out too often. */
  isListed(f) {
    return f.chain === this.chain && f.listed && this.oddBlocks(f).length < this.limits.oddAfter;
  }

  isActive(f, now = this.now()) {
    return this.isListed(f) && now - Date.parse(f.last) < this.limits.activeMs;
  }

  /** The counts: this chain's listed operators, those running now, and their reports. */
  info() {
    const now = this.now();
    let operators = 0;
    let active = 0;
    let reports = 0;
    for (const f of this.byKey.values()) {
      if (!this.isListed(f)) continue;
      operators += 1;
      reports += f.reports;
      if (this.isActive(f, now)) active += 1;
    }
    return { operators, active, reports };
  }

  /** Keys on this chain that are reporting and not listed yet, none of whose reports differed,
   *  heard from within activeMs: the page shows them as joining, with how many reports matched. */
  pending() {
    const now = this.now();
    return [...this.byKey.values()]
      .filter((f) => f.chain === this.chain && !f.listed && f.disagreed === 0 && now - Date.parse(f.last) < this.limits.activeMs)
      .map((f) => ({ key: f.key, job: "checks", since: f.first, matched: f.matched, needs: this.limits.listAfter }))
      .sort((a, b) => Date.parse(a.since) - Date.parse(b.since))
      .slice(0, this.limits.listMax);
  }

  /** What the page lists: this chain's listed operators, those running first, then the
   *  longest-running. */
  list() {
    const now = this.now();
    const rows = [...this.byKey.values()]
      .filter((f) => this.isListed(f))
      .map((f) => {
        // The block its last report says differs, and what the others make of it.
        const differs = f.disagrees !== null ? f.disagrees : f.agrees === false ? f.slot : null;
        const verdict = differs === null ? null : this.verdict(f, differs);
        const odd = { at: this.oddBlocks(f), after: this.limits.oddAfter };
        return { key: f.key, first: f.first, last: f.last, active: this.isActive(f, now), reports: f.reports, slot: f.slot, from: f.from, checked: f.checked, agrees: f.agrees, disagrees: f.disagrees, disagreed: f.disagreed, verdict, odd, solana: f.solana, answers: f.answers, software: f.software };
      })
      .sort((a, b) => Number(b.active) - Number(a.active) || Date.parse(a.first) - Date.parse(b.first));
    const { operators, active, reports } = this.info();
    return { count: operators, active, reports, at: new Date(now).toISOString(), list: rows.slice(0, this.limits.listMax) };
  }
}

module.exports = { Operators, OperatorError, parseReport, HEADING };
