"use strict";

// Private questions, from the question to the answer and its receipt:
//
//   1. Two of the machines the team approved (machines.cjs) that are working now with the model
//      are picked at random.
//   2. Both are given the same question over their link to the terminal (link.cjs), with the
//      same seed, so the engine writes the same answer on both, to the byte.
//   3. The two answers have to be the same. When they aren't, or a machine doesn't answer, the
//      person gets an error and no answer.
//   4. A receipt is kept (receipt.cjs), and the answer goes back with the receipt and its salt,
//      only to the person who asked, in the answer to their request.
//
// Nothing here keeps a question or an answer once the request is answered, and the log only ever
// hears machines' keys and what went wrong.

const crypto = require("crypto");
const { PublicKey } = require("@solana/web3.js");
const { waitingConversation } = require("./account.cjs");
const { fingerprint } = require("./receipt.cjs");

const LIMITS = {
  textMax: 500, // characters in one question
  maxNew: 192, // tokens in one answer
  perClientHour: 20, // questions one reader may send in an hour
  atOnce: 4, // questions being answered at the same time, everyone's
  handOutMs: 30_000, // how long a machine has to ask for work and be handed the question
  withinMs: 90_000, // and then to send its answer
};
// How tokens are drawn, in 16.16: as readers' chats on the chain draw them (apps/terminal/chat),
// temperature 0.7, min-p 0.1, and a repetition penalty of 1.15 over the last 64.
const SAMPLING = { temp: 45875, minP: 6554, repeat: 75366, repeatWindow: 64 };

class PrivateError extends Error {
  constructor(code, status, message, retryIn) {
    super(message);
    this.name = "PrivateError";
    this.code = code;
    this.status = status;
    this.retryIn = retryIn;
  }
}

/** A question as it is sent: spaces collapsed, trimmed. Throws a PrivateError when it is empty or
 *  too long, or holds control characters or a chat format's markers. */
function cleanQuestion(raw, textMax = LIMITS.textMax) {
  if (typeof raw !== "string") throw new PrivateError("text", 400, "Type a message first.");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw)) throw new PrivateError("text", 400, "That message has characters that can't be sent. Type it again.");
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) throw new PrivateError("text", 400, "Type a message first.");
  if (text.length > textMax) throw new PrivateError("text", 400, `A message can be up to ${textMax} characters. That one is ${text.length}.`);
  if (/<\||\|>/.test(text)) throw new PrivateError("text", 400, "A message can't contain <| or |>.");
  return text;
}

const sameAnswer = (a, b) => a.ended === b.ended && a.fingerprint === b.fingerprint && a.tokens.length === b.tokens.length && a.tokens.every((t, i) => t === b.tokens[i]);

class PrivateDesk {
  /**
   * `models` gives a model's wording ({ id, address, vocab, bos, maxSeq, prompt(text), words(tokens) })
   * by id (`wording`) and by address (`wordingAt`), or null. `approved()` is the set of approved
   * machines' keys (it throws when the list can't be read). `link` is a WorkLink, `receipts` a
   * Receipts. `random(n)` gives n random bytes; `now` is the clock; `log` hears what went wrong.
   */
  constructor({ models, approved, link, receipts, random = crypto.randomBytes, now = () => Date.now(), limits = {}, log = () => {} }) {
    Object.assign(this, { models, approved, link, receipts, random, now, log });
    this.L = { ...LIMITS, ...limits };
    this.running = 0;
    this.sent = new Map(); // client -> times of questions in the last hour
  }

  info() {
    return { textMax: this.L.textMax, maxNew: this.L.maxNew };
  }

  /** The receipt with id `id`, as kept, or null. */
  receipt(id) {
    return this.receipts.find(id);
  }

  /**
   * Answers `raw`, from `client`, with model `model` (an id the chat page lists). Returns
   * { reply, tokens, ended, receipt: { id, model, machines, recorded }, salt }, or throws a
   * PrivateError a page can show.
   */
  async ask({ model, text: raw, client }) {
    const text = cleanQuestion(raw, this.L.textMax);
    const m = typeof model === "string" ? this.models.wording(model) : null;
    if (!m) throw new PrivateError("model", 400, "Choose a model that is running now.");
    const prompt = await m.prompt(text);
    if (prompt.length + this.L.maxNew > m.maxSeq) throw new PrivateError("long", 400, "That message is too long for the model to answer.");
    const pair = this.pick(m.address);
    this.count(client);
    this.running += 1;
    try {
      const answer = await this.both(pair, m, prompt);
      const salt = this.random(32);
      const id = fingerprint({ salt, model: new PublicKey(m.address).toBytes(), prompt, answer: answer.tokens });
      const recorded = this.receipts.add({ id, model: m.address, machines: pair });
      if (!recorded) this.log("private: a receipt couldn't be kept");
      return { reply: m.words(answer.tokens), tokens: answer.tokens, ended: answer.ended, receipt: { id, model: m.address, machines: pair, recorded }, salt: salt.toString("hex") };
    } finally {
      this.running -= 1;
    }
  }

  /** Counts a question from `client`, or refuses it when they or everyone have asked too many. */
  count(client) {
    if (this.running >= this.L.atOnce) throw new PrivateError("busy", 503, "Too many private questions are being answered right now. Try again in a minute.", 60);
    const t = this.now();
    const times = (this.sent.get(client) || []).filter((s) => s > t - 3600_000);
    if (times.length >= this.L.perClientHour) throw new PrivateError("rate", 429, `That's ${this.L.perClientHour} private messages in an hour, the most one reader can send. Try again later.`, Math.ceil((times[0] + 3600_000 - t) / 1000));
    this.sent.set(client, [...times, t]);
  }

  /** Two approved machines working now with the model at `address`, picked at random. */
  pick(address) {
    let keys;
    try {
      keys = this.approved();
    } catch (e) {
      this.log(`private: the list of approved machines can't be read (${e.message})`);
      throw new PrivateError("closed", 503, "Private answers aren't open right now.");
    }
    const working = this.link.working(keys, address);
    if (working.length < 2) throw new PrivateError("machines", 503, "A private answer needs two approved machines, and fewer are working with this model right now. Try again later.", 60);
    const order = working.map((key) => [this.random(4).readUInt32LE(0), key]).sort((a, b) => a[0] - b[0]);
    return [order[0][1], order[1][1]];
  }

  /** The answer both machines in `pair` wrote to `prompt`, when they wrote the same one. */
  async both(pair, m, prompt) {
    const requestSlot = this.random(6).readUIntLE(0, 6) + 1;
    const account = waitingConversation({
      owner: this.random(32),
      model: new PublicKey(m.address).toBytes(),
      id: this.random(8).readBigUInt64LE(0),
      vocab: m.vocab,
      bos: m.bos,
      sampling: SAMPLING,
      rng: this.random(8).readBigUInt64LE(0) || 1n,
      requestSlot,
      maxNew: this.L.maxNew,
      tokens: prompt,
    });
    const job = { conversation: new PublicKey(this.random(32)).toBase58(), requestSlot, model: m.address, account: account.toString("base64") };
    const times = { handOutMs: this.L.handOutMs, withinMs: this.L.withinMs };
    const settled = await Promise.allSettled(pair.map((key) => this.link.give(key, job, times)));
    const failed = settled.findIndex((s) => s.status === "rejected");
    if (failed >= 0) {
      this.log(`private: ${pair[failed]} didn't answer (${settled[failed].reason.message})`);
      throw new PrivateError("unanswered", 503, "One of the two machines didn't answer, so there is no answer. Send your message again.");
    }
    const [a, b] = settled.map((s) => s.value);
    if (!sameAnswer(a, b)) {
      this.log(`private: ${pair[0]} and ${pair[1]} wrote different answers to the same question`);
      throw new PrivateError("differ", 502, "The two machines wrote different answers, so neither is given. Send your message again.");
    }
    if (a.tokens.some((t) => t >= m.vocab)) {
      this.log(`private: ${pair[0]} and ${pair[1]} wrote tokens the model doesn't have`);
      throw new PrivateError("differ", 502, "The machines' answer isn't one the model could write, so it isn't given. Send your message again.");
    }
    return a;
  }

  /**
   * Whether `prompt` and `answer`, with the answer's `tokens` and `salt` (hex), are what receipt
   * `id` was given for. Returns { match, why?, receipt? }; throws a PrivateError when it can't be
   * told here.
   */
  async check({ id, salt, prompt, answer, tokens }) {
    const receipt = this.receipts.find(id);
    if (!receipt) return { match: false, why: "There is no receipt with that id here." };
    if (typeof salt !== "string" || !/^[0-9a-f]{64}$/.test(salt)) throw new PrivateError("salt", 400, "The salt is the 64 letters and digits that came with the receipt.");
    if (!Array.isArray(tokens) || tokens.length > this.L.maxNew || !tokens.every((t) => Number.isInteger(t) && t >= 0)) throw new PrivateError("tokens", 400, "The answer's tokens are the list of numbers that came with the receipt.");
    const m = this.models.wordingAt(receipt.model);
    if (!m) throw new PrivateError("model", 409, "The model that wrote this answer isn't running here now, so it can't be checked.");
    if (typeof answer !== "string" || m.words(tokens) !== answer) return { match: false, why: "Those tokens don't read as that answer.", receipt };
    const asked = await m.prompt(cleanQuestion(prompt, this.L.textMax));
    const again = fingerprint({ salt: Buffer.from(salt, "hex"), model: new PublicKey(receipt.model).toBytes(), prompt: asked, answer: tokens });
    return again === receipt.id ? { match: true, receipt } : { match: false, why: "That isn't the question, the answer and the salt this receipt was given for.", receipt };
  }
}

module.exports = { PrivateDesk, PrivateError, cleanQuestion, LIMITS, SAMPLING };
