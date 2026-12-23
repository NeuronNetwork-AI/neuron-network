"use strict";

const http = require("http");
const { Keypair } = require("@solana/web3.js");
const { ChatModel, StorySession } = require("./session.cjs");

const AUTHORITY_BYTES = 32;
const TOKENS_AT = 44;
const MAX_SEQ = 256;
const LAYERS = 2;
const BYTE_WORDS = 256;
const UNITS_A_STEP = 8;
const RUNNING = 0;
const ENDED = 1;
const LIMIT = 3;
const EACH_WHOLE = () => UNITS_A_STEP;
const TWO_A_READ = () => 2;

const SMALL_MODEL = {
  n_layers: LAYERS,
  part_layers: LAYERS,
  max_seq: MAX_SEQ,
  tokens_offset: TOKENS_AT,
  head_len: TOKENS_AT + 4 * MAX_SEQ,
  kv_parts: [1],
  parts: [1, 1, 1, 1, 1],
  layer_parts: [[1], [2]],
  emb_parts: [3, 4],
  emb_cols: BYTE_WORDS / 2,
  classifier_parts: [3, 4],
  vocab: Array.from({ length: BYTE_WORDS }, (_, byte) => [byte]),
};

class StepChain {
  constructor(model, { prompt, reply, maxNew = MAX_SEQ, unitsOf = EACH_WHOLE, landsAt = TWO_A_READ }) {
    this.model = model;
    this.reply = [...reply];
    this.unitsOf = unitsOf;
    this.landsAt = landsAt;
    this.reads = 0;
    this.mostWaiting = 0;
    this.queue = [];
    this.landed = new Set();
    this.sent = 0;
    this.state = { pos: 0, layer: 0, nPrompt: prompt.length, done: RUNNING, stopAt: prompt.length + maxNew, tokens: [...prompt] };
  }

  take({ id, params: [transaction] }) {
    const n = (this.sent += 1);
    const units = this.unitsOf(n);
    if (units === null) return { id, error: { code: -32002, message: "refused" } };
    this.queue.push({ signature: `step ${n}`, units, accounts: new Set(JSON.parse(Buffer.from(transaction, "base64"))) });
    this.mostWaiting = Math.max(this.mostWaiting, this.queue.length);
    return { id, result: `step ${n}` };
  }

  land() {
    this.reads += 1;
    for (const { signature, units, accounts } of this.queue.splice(0, this.landsAt(this.reads))) {
      this.landed.add(signature);
      for (let unit = 0; unit < units && this.runUnit(accounts); unit++);
    }
  }

  runUnit(accounts) {
    const { state, model } = this;
    const isWriting = state.pos + 1 >= state.nPrompt;
    const read = model.unitParts(state.layer, isWriting, state.tokens[state.pos]);
    const hasWhatItReads = read.every((part) => accounts.has(model.parts[part - 1].toBase58()));
    if (state.done !== RUNNING || !hasWhatItReads) return false;
    const units = LAYERS + (isWriting ? model.classifierUnits : 1);
    state.layer += 1;
    if (state.layer < units) return true;
    if (isWriting && !this.pick()) return false;
    state.pos += 1;
    state.layer = 0;
    return !isWriting;
  }

  pick() {
    const { state } = this;
    if (!this.reply.length) {
      state.done = ENDED;
      return false;
    }
    state.tokens.push(this.reply.shift());
    if (state.tokens.length >= state.stopAt) state.done = LIMIT;
    return true;
  }

  account() {
    const { pos, layer, nPrompt, done, stopAt, tokens } = this.state;
    const body = Buffer.alloc(this.model.info.head_len);
    [[4, MAX_SEQ], [8, pos], [12, layer], [16, tokens.length], [20, nPrompt], [24, done], [36, stopAt]].forEach(([at, value]) => body.writeUInt32LE(value, at));
    const wide = this.model.info.token_bytes === 4;
    tokens.forEach((token, i) => (wide ? body.writeUInt32LE(token, TOKENS_AT + 4 * i) : body.writeUInt16LE(token, TOKENS_AT + 2 * i)));
    return { owner: this.model.program, data: Buffer.concat([Buffer.alloc(AUTHORITY_BYTES), body]) };
  }
}

async function rpcOf(t, chain) {
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.end(JSON.stringify(JSON.parse(body).map((call) => chain.take(call))));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

async function turnOn(t, { info = {}, ...turn }) {
  const [program, address, session, payer] = Array.from({ length: 4 }, () => Keypair.generate());
  const model = await ChatModel.at({ ...SMALL_MODEL, ...info }, program.publicKey, address.publicKey);
  const chain = new StepChain(model, turn);
  const connection = {
    rpcEndpoint: await rpcOf(t, chain),
    getSlot: async () => 1,
    getLatestBlockhash: async () => ({ blockhash: "a blockhash" }),
    getSignatureStatuses: async ([signature]) => ({ value: [chain.landed.has(signature) ? { slot: 1 } : null] }),
    getAccountInfo: async () => (chain.land(), chain.account()),
  };
  const accountsIn = (instructions) => instructions.flatMap(({ keys }) => keys.map(({ pubkey }) => pubkey.toBase58()));
  const llm = { connection, payer, stepPayer: payer, ix: (tag, body, keys) => ({ keys }), build: (instructions) => ({ serialize: () => Buffer.from(JSON.stringify(accountsIn(instructions))) }) };
  return { chain, connection, story: await StorySession.attach(llm, model, session.publicKey) };
}

module.exports = { turnOn };
