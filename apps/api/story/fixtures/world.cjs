"use strict";

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { openStory, openFeed, openState, loadCast } = require("../index.ts");

const CAST_FILE = loadCast();
const INFO = { name: "a-model", bos: 1, fingerprint: "ab", blob_len: 9, max_seq: 100_000 };
const vocab = Array.from({ length: 256 }, (_, i) => Buffer.from([i]));
let made = 0;
const keypair = () => Keypair.fromSeed(crypto.createHash("sha256").update(`the world's key ${made++}`).digest());
const address = () => keypair().publicKey;
const [PROGRAM, MODEL_AT] = [address(), address()];
const sign = (kp, message) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
const spelled = (k) => [...String(k)].map((digit) => "bcdfghjklm"[digit]).join("a");
const bytes = (text) => [...Buffer.from(text, "utf8")];

function world() {
  const w = { sessions: new Map(), asked: [], breaks: 0, slot: 10, restarts: 0, chains: 1, keepsChain: true, count: 0, reply: null };
  w.genesis = [address().toBase58(), address().toBase58(), address().toBase58()];
  w.boot = (fresh) => ({
    llm: {}, keys: null, model: { vocab, parts: [], address: MODEL_AT },
    node: { fresh, url: "http://node.test", program: PROGRAM, genesis: { genesis_blockhash: w.genesis[w.chains - 1] }, connection: { getSlot: async () => ++w.slot } },
  });
  w.chain = w.boot(true);
  w.restart = async () => {
    w.restarts += 1;
    if (!w.keepsChain) w.chains += 1;
    w.chain = w.boot(!w.keepsChain);
  };
  const answer = (prompt) => {
    const question = prompt.split("user\n").pop().split("<|im_end|>")[0];
    const k = ++w.count;
    const own = w.reply && w.reply(question, k);
    if (own !== null && own !== undefined) return own;
    const words = ["Wo", "it", "tho", "pla"].map((start) => start + spelled(k)).join(" ");
    return /^What does|asks| say about /.test(question) ? `"${words}!"` : `${words}.`;
  };
  w.Session = class {
    constructor(model, key) { this.model = model; this.session = key; }
    get at() { return w.sessions.get(this.session.toBase58()); }
    static async create(llm, model, { prompt }) {
      const s = new this(model, address());
      w.sessions.set(s.session.toBase58(), { tokens: [], done: 1 });
      s.lastTx = await s.append(prompt);
      return s;
    }
    static async attach(llm, model, key) { return new this(model, key); }
    async append(tokens) {
      if (w.breaks > 0) { w.breaks -= 1; throw new Error("the node went away"); }
      this.at.tokens.push(...tokens);
      this.at.nPrompt = this.at.tokens.length;
      this.at.done = 0;
      w.asked.push(Buffer.from(tokens).toString());
      return `tx${w.asked.length}`;
    }
    async rewind(n) {
      if (this.at.done === 0) throw new Error("the answer isn't finished");
      this.at.tokens.length = n;
    }
    async close() { w.sessions.delete(this.session.toBase58()); }
    async read() { if (!this.at) throw new Error("gone"); return { ...this.at, tokens: [...this.at.tokens] }; }
    async run({ onTokens, onProgress }) {
      const tokens = bytes(answer(this.text(this.at.tokens)));
      if (onProgress) onProgress({ sent: 1, writing: true });
      if (onTokens) onTokens(tokens);
      this.at.tokens.push(...tokens);
      this.at.done = 1;
      return { tokens, done: 1, sent: 2, slots: [1, 2], ms: 5 };
    }
    text(tokens) { return Buffer.from(tokens).toString("utf8"); }
  };
  w.questions = () => w.asked.map((a) => (a.split("user\n")[1] || "").split("<|im_end|>")[0]).filter(Boolean);
  return w;
}

function place(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-story-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function told(dir, w, { turns = 4, profiles = null, picks = null, ...more } = {}) {
  const feed = openFeed({ recording: true });
  const state = openState({ file: path.join(dir, "state.json"), model: INFO.name });
  const saved = state.load();
  if (saved) feed.restore(saved);
  const said = [];
  const story = await openStory({
    state, saved, feed, info: INFO, encode: async (text) => bytes(text), castFile: CAST_FILE, seed: 6,
    chain: () => w.chain, restart: w.restart, onNewChain: () => {}, Session: w.Session, lane: false, kept: w.keepsChain,
    turns, seasonTurns: Infinity, pauseMs: 0, sleep: async () => {}, soFar: false, asks: { file: path.join(dir, "asks.jsonl") }, recordFile: path.join(dir, "story.jsonl"), pages: null,
    stopping: () => false, debug: false, log: (m) => said.push(m), ...more,
  });
  await story.carryOn({ picks, profiles });
  const events = (type) => feed.recorded.filter((e) => e.type === type);
  return { story, feed, state, said, events };
}
const entriesOf = (dir, name = "story.jsonl") => fs.readFileSync(path.join(dir, name), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const ask = (story, to, kp = keypair()) => {
  const { sign: message } = story.asks.prepare({ wallet: kp.publicKey.toBase58(), to, text: "What is it?" }, to);
  return story.asks.submit({ message, signature: sign(kp, message) }, to);
};

module.exports = { INFO, address, ask, entriesOf, keypair, place, told, world };
