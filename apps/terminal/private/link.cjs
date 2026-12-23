"use strict";

// Private questions travel on the link operators' machines already have with the terminal. A
// machine that writes answers (`neuron-node write`) calls the terminal's /sync/work routes, and the
// terminal passes them on to its node (apps/terminal/operators/work.cjs). Before a take, words or
// answers call goes on, the WorkLink here is asked about it:
//
//   - take: a machine with a private question waiting for it, and with nothing else in hand, is
//     given that question instead of being passed on to the node. The question is a conversation
//     waiting on the model lane (account.cjs) that was never on the chain. While the machine
//     writes it, its takes are held here, so it takes no other work until it has answered.
//   - words: the words of a private answer are dropped. The node would send them on to anyone
//     watching.
//   - answers: a private answer is kept for the question it answers and never reaches the node.
//
// Every other call goes on as it came. Calls are signed by the machine's key, the same way the
// node checks them (apps/chain/node/src/outside.rs, `Signed`): a machine is given a private question
// only on a take its own key signed, newer than the last take it was given one on, so a take
// someone saw and sends again brings them nothing. Nothing here keeps a question's words, and
// nothing is written to disk or to the log.

const { verifySignature } = require("../signatures/index.cjs");

const HEADINGS = {
  take: "Neuron Network: an operator's machine asks for work",
  words: "Neuron Network: words an operator's machine is writing",
  answers: "Neuron Network: answers an operator's machine wrote",
};
const VERSION = 1;
// As the node allows (outside.rs MAX_CLOCK_SECS and MAX_WAIT_MS).
const MAX_CLOCK_SECS = 300;
const MAX_WAIT_MS = 20_000;
// A machine counts as working when its last take was this recent.
const SEEN_WITHIN_MS = 60_000;
// The most machines remembered as seen, so that takes signed by made-up keys can't fill memory.
const SEEN_MOST = 1000;
const NO_STANDING = { written: 0, late: 0, wrong: 0, behind: 0 };

class LinkError extends Error {
  /** `reason`: "unreached" (no take came to hand it over) or "late" or "wrong" (its answer). */
  constructor(reason, message) {
    super(message);
    this.name = "LinkError";
    this.reason = reason;
  }
}

class WorkLink {
  /**
   * `genesis()` is the chain's genesis blockhash, which every signed call names. `standing(key)`
   * is what the node says the key has done ({ written, late, wrong, behind }, or null for
   * nothing yet), and `chances` how many wrong answers it may send: the machine is told them with
   * a private question as the node would tell it. `now` is the clock, in milliseconds.
   */
  constructor({ genesis, standing, chances, now = () => Date.now() }) {
    this.genesis = genesis;
    this.standing = standing;
    this.chances = chances;
    this.now = now;
    this.seen = new Map(); // key -> { atMs, models }
    this.queued = new Map(); // key -> jobs waiting for that key's next take
    this.inHand = new Map(); // key -> the job it is writing
    this.open = new Map(); // "<conversation> <key>" -> a job queued or in hand
    this.conversations = new Map(); // conversation -> how many machines have it open
    this.givenAt = new Map(); // key -> the time of the take it was last given a job on
  }

  /** The machines among `keys` that asked for work within the last minute holding `model`, and
   *  have no private question waiting or in hand. */
  working(keys, model) {
    const since = this.now() - SEEN_WITHIN_MS;
    return [...keys].filter((key) => {
      const seen = this.seen.get(key);
      return seen && seen.atMs >= since && seen.models.has(model) && !this.inHand.has(key) && !this.queued.has(key);
    });
  }

  /**
   * Gives `key` the question `job` ({ conversation, requestSlot, account (base64), model }) at its
   * next take, and resolves with its answer as the machine sent it (outside.rs AnswerRecord).
   * Rejects with a LinkError when no take comes within `handOutMs`, or no answer within `withinMs`
   * of handing it over.
   */
  give(key, job, { handOutMs, withinMs }) {
    return new Promise((resolve, reject) => {
      const entry = { key, ...job, withinMs, resolve, reject, timer: null, held: new Set(), done: false };
      entry.timer = setTimeout(() => this.settle(entry, new LinkError("unreached", "the machine didn't ask for work in time")), handOutMs);
      this.queued.set(key, [...(this.queued.get(key) || []), entry]);
      this.open.set(`${job.conversation} ${key}`, entry);
      this.conversations.set(job.conversation, (this.conversations.get(job.conversation) || 0) + 1);
    });
  }

  /**
   * What to answer a machine's call to /sync/work/<route>, signed by `key` with `signature`
   * (base64) over `body` (the text as it came): { status, body } to answer it here, or null to pass
   * it on to the node as it is.
   */
  async call({ route, key, signature, body }) {
    if (route === "take") return this.take(key, signature, body);
    if (route === "words") return this.words(body);
    if (route === "answers") return this.answers(key, signature, body);
    return null;
  }

  async take(key, signature, body) {
    const signed = this.signed("take", key, signature, body);
    if (!signed) return null;
    const call = signed.call;
    if (!call || !Array.isArray(call.models) || !Array.isArray(call.holding) || !Number.isInteger(call.room)) return null;
    this.see(key, call.models);
    const writing = this.inHand.get(key);
    if (writing) {
      const settled = await this.settledWithin(writing, Math.min(Number(call.waitMs) || 0, MAX_WAIT_MS));
      return settled ? null : this.given(key, []);
    }
    const [next] = this.queued.get(key) || [];
    const fresh = signed.at > (this.givenAt.get(key) ?? -Infinity);
    if (!next || !fresh || call.room < 1 || call.holding.length || !call.models.includes(next.model)) return null;
    this.handOver(key, next);
    this.givenAt.set(key, signed.at);
    return this.given(key, [{ conversation: next.conversation, requestSlot: next.requestSlot, account: next.account, withinMs: next.withinMs }]);
  }

  words(body) {
    const said = parse(body);
    const words = said && said.call && Array.isArray(said.call.words) ? said.call.words : [];
    return words.some((w) => w && this.conversations.has(w.conversation)) ? { status: 204, body: null } : null;
  }

  answers(key, signature, body) {
    const loose = parse(body);
    const records = loose && loose.call && Array.isArray(loose.call.answers) ? loose.call.answers : [];
    if (!records.some((a) => a && this.conversations.has(a.conversation))) return null;
    if (!this.signed("answers", key, signature, body)) return { status: 403, body: { error: "key", message: "An answer to a private question is taken only when the machine it was given to signed it." } };
    const took = records.map((record) => {
      const job = record && this.open.get(`${record.conversation} ${key}`);
      if (!job || this.inHand.get(key) !== job || record.request_slot !== job.requestSlot) return "not yours";
      if (!isAnswer(record)) {
        this.settle(job, new LinkError("wrong", "the machine sent something that isn't an answer"));
        return "wrong";
      }
      this.settle(job, null, record);
      return "taken";
    });
    return { status: 200, body: { answers: took, standing: this.standingOf(key) } };
  }

  /** The call `body` is, if `key` signed it for `route` on this chain within the node's few minutes. */
  signed(route, key, signature, body) {
    if (typeof key !== "string" || typeof signature !== "string" || typeof body !== "string") return null;
    if (!body.startsWith(`${HEADINGS[route]}\n`) || !verifySignature(body, signature, key)) return null;
    const said = parse(body);
    const near = said && Number.isInteger(said.at) && Math.abs(said.at - this.now() / 1000) <= MAX_CLOCK_SECS;
    return near && said.v === VERSION && said.genesis === this.genesis() ? said : null;
  }

  see(key, models) {
    this.seen.delete(key);
    this.seen.set(key, { atMs: this.now(), models: new Set(models) });
    while (this.seen.size > SEEN_MOST) this.seen.delete(this.seen.keys().next().value);
  }

  handOver(key, job) {
    const rest = this.queued.get(key).slice(1);
    if (rest.length) this.queued.set(key, rest);
    else this.queued.delete(key);
    clearTimeout(job.timer);
    job.timer = setTimeout(() => this.settle(job, new LinkError("late", "the machine didn't answer in time")), job.withinMs);
    this.inHand.set(key, job);
  }

  /** Ends `job`, with its answer or an error, and lets the takes held for it go. */
  settle(job, error, record) {
    if (job.done) return;
    job.done = true;
    clearTimeout(job.timer);
    this.open.delete(`${job.conversation} ${job.key}`);
    const others = this.conversations.get(job.conversation) - 1;
    if (others) this.conversations.set(job.conversation, others);
    else this.conversations.delete(job.conversation);
    if (this.inHand.get(job.key) === job) this.inHand.delete(job.key);
    const waiting = (this.queued.get(job.key) || []).filter((j) => j !== job);
    if (waiting.length) this.queued.set(job.key, waiting);
    else this.queued.delete(job.key);
    for (const wake of job.held) wake();
    if (error) job.reject(error);
    else job.resolve(record);
  }

  /** Whether `job` ends within `ms`. */
  settledWithin(job, ms) {
    return new Promise((resolve) => {
      const wake = () => {
        clearTimeout(timer);
        job.held.delete(wake);
        resolve(job.done === true);
      };
      const timer = setTimeout(wake, ms);
      job.held.add(wake);
    });
  }

  given(key, jobs) {
    return { status: 200, body: { jobs, standing: this.standingOf(key), chances: this.chances, sharePct: 100 } };
  }

  standingOf(key) {
    const said = this.standing(key) || NO_STANDING;
    const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
    return { written: count(said.written), late: count(said.late), wrong: count(said.wrong), behind: count(said.behind) };
  }
}

/** The JSON line after a signed call's heading, or null. */
function parse(body) {
  if (typeof body !== "string") return null;
  try {
    return JSON.parse(body.slice(body.indexOf("\n") + 1));
  } catch {
    return null;
  }
}

function isAnswer(record) {
  return Array.isArray(record.tokens) && record.tokens.every((t) => Number.isInteger(t) && t >= 0) && Number.isInteger(record.ended) && typeof record.fingerprint === "string" && /^[0-9a-f]{64}$/.test(record.fingerprint);
}

module.exports = { WorkLink, LinkError, HEADINGS };
