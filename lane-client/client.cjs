"use strict";

const { Connection, PublicKey } = require("@solana/web3.js");
const { LaneSession, LaneEvents, rpc } = require("./lane.cjs");
const { Sender } = require("./sender.cjs");
const { LaneError, explain } = require("./errors.cjs");

const DEFAULT_MAX_NEW = 128;

class NeuronLane {
  constructor({ rpc: url, wallet, tokenizer = null, level = null }) {
    if (level !== null && level !== 0 && level !== 1) throw new LaneError("refused", `level is 0 or 1, not ${level}: it says how many times each answer to this app is checked before a block holds it.`);
    this.level = level;
    this.url = url;
    this.wallet = wallet;
    this.tokenizer = tokenizer;
    this.connection = new Connection(url, "confirmed");
    this.sender = new Sender(this.connection, wallet);
  }

  async guard(work) {
    try {
      return await work();
    } catch (e) {
      throw explain(e, { rpc: this.url, wallet: this.wallet.publicKey.toBase58() });
    }
  }

  models() {
    return this.guard(async () => {
      const { value } = await rpc(this.connection, "getLaneModels", []);
      return value.live.map((m) => ({ address: m.model, readPrice: m.readPrice, writePrice: m.writePrice, context: m.context, vocab: m.vocab, bos: m.bos, liveSlot: m.liveSlot }));
    });
  }

  async open(address, { sampling = {}, id = null } = {}) {
    const models = await this.models();
    const model = models.find((m) => m.address === String(address));
    if (!model) throw new LaneError("no-such-model", `${address} is not one of this chain's models. lane.models() lists the ones it has.`);
    return new Conversation(this, model, { sampling, id });
  }

  close() {
    LaneEvents.for(this.connection).close();
  }
}

class Conversation {
  constructor(lane, model, { sampling, id }) {
    this.lane = lane;
    this.model = model;
    this.sampling = sampling;
    this.id = id;
    this.session = null;
    this.held = 0;
  }

  get address() {
    return this.session ? this.session.session.toBase58() : null;
  }

  ask(question, { maxNew = DEFAULT_MAX_NEW, onText, timeoutMs } = {}) {
    return this.lane.guard(async () => {
      const { tokenizer } = this.lane;
      const first = !this.session;
      let words = question;
      if (typeof question === "string") {
        if (!tokenizer) throw new LaneError("refused", "Giving a question as text needs a tokenizer: pass one to NeuronLane, or give the question as word ids.");
        words = tokenizer.encode(question, first);
      }
      if (this.held + words.length + maxNew > this.model.context) {
        throw new LaneError("question-too-long", `The question is ${words.length} words and you asked for up to ${maxNew} words of answer, but the conversation holds ${this.model.context} words in all (${this.held} already used). Make the question shorter or ask for a shorter answer.`);
      }
      const model = { address: new PublicKey(this.model.address), info: { max_seq: this.model.context }, vocab: tokenizer ? tokenizer.vocab : [] };
      if (first) this.session = await LaneSession.create(this.lane.sender, model, { prompt: words, maxNew, sampling: this.sampling, id: this.id, level: this.lane.level });
      else await this.session.append(words, maxNew);
      let previous = words[words.length - 1];
      const decoder = new TextDecoder("utf-8");
      const onTokens = (tokens) => {
        if (!onText || !tokenizer) return;
        const bytes = [];
        for (const t of tokens) {
          bytes.push(tokenizer.piece(previous, t));
          previous = t;
        }
        const piece = decoder.decode(Buffer.concat(bytes), { stream: true });
        if (piece) onText(piece);
      };
      const r = await this.session.run({ onTokens, timeoutMs });
      this.held = r.nTokens;
      const text = tokenizer ? tokenizer.decode(r.tokens, words[words.length - 1]) : null;
      return { text, tokens: r.tokens, conversation: this.address, slot: r.slots[1], askSignature: this.session.lastTx, ended: ENDED_NAMES[r.done] };
    });
  }

  end() {
    return this.lane.guard(async () => {
      if (!this.session) return { returnedLamports: 0, signature: null };
      const { lamports } = await this.session.read();
      await this.session.close();
      const session = this.session;
      this.session = null;
      this.held = 0;
      return { returnedLamports: lamports, signature: session.closeTx };
    });
  }
}

const ENDED_NAMES = { 0: "running", 1: "turn", 2: "full", 3: "limit" };

module.exports = { NeuronLane, Conversation };
