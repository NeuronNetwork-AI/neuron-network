"use strict";

const assert = require("node:assert/strict");
const crypto = require("crypto");
const { PublicKey, Transaction } = require("@solana/web3.js");
const { MAX_TEXT_LEN } = require("../pages/cutting.ts");
const { CHUNK, ZERO, textHash, nextHead } = require("../pages/hashes.ts");
const { headerBytes } = require("../pages/header.ts");
const { PROGRAM_ID, RECORD_LEN, decodeIx, recordPda } = require("../pages/program.ts");

class FakeSolana {
  constructor(recorder, id = 1) {
    this.recorder = recorder;
    this.record = recordPda(id);
    this.state = { pageCount: 0, nextEntry: 0, recordHead: ZERO, head: ZERO, textBytes: 0, open: false, page: null, written: 0, textHash: ZERO, last: null, lastTextHash: ZERO };
    this.sent = [];
    this.steps = [{ signature: "sig0", blockTime: 0, instruction: { name: "initialize", id, recorder: recorder.publicKey } }];
    this.fail = [];
    this.unseen = false;
    this.asked = 0;
    this.pages = [];
    this.text = Buffer.alloc(0);
    this.n = 0;
    this.raw = [];
    this.blockhashes = 0;
  }
  account() {
    const s = this.state;
    const blank = { index: 0, firstEntry: 0, lastEntry: 0, prevRecordHead: ZERO, recordHead: ZERO, firstTurn: 0, lastTurn: 0, lines: 0, chainSlot: 0, fromTs: 0, toTs: 0, textLen: 0 };
    const data = Buffer.alloc(RECORD_LEN);
    crypto.createHash("sha256").update("account:StoryRecord").digest().copy(data, 0, 0, 8);
    this.recorder.publicKey.toBuffer().copy(data, 8);
    this.recorder.publicKey.toBuffer().copy(data, 40);
    data.writeBigUInt64LE(1n, 72);
    data.writeBigUInt64LE(BigInt(s.pageCount), 80);
    data.writeBigUInt64LE(BigInt(s.nextEntry), 88);
    s.recordHead.copy(data, 96);
    s.head.copy(data, 128);
    data.writeBigUInt64LE(BigInt(s.textBytes), 160);
    headerBytes(s.last || blank).copy(data, 176);
    s.lastTextHash.copy(data, 312);
    data[344] = s.open ? 1 : 0;
    headerBytes(s.page || blank).copy(data, 345);
    data.writeUInt32LE(s.written, 481);
    s.textHash.copy(data, 485);
    return data;
  }
  apply(d) {
    const s = this.state;
    const refuse = (why) => {
      throw new Error(`custom program error: ${why}`);
    };
    if (d.name === "open_page") {
      const h = d.header;
      if (s.open) refuse("PageOpen");
      if (h.index !== s.pageCount) refuse("WrongPage");
      if (h.firstEntry !== s.nextEntry) refuse("WrongEntry");
      if (h.lastEntry < h.firstEntry) refuse("EmptyPage");
      if (!h.prevRecordHead.equals(s.recordHead)) refuse("WrongRecordHead");
      if (!(h.textLen > 0 && h.textLen <= MAX_TEXT_LEN)) refuse("BadTextLength");
      Object.assign(s, { open: true, page: h, written: 0, textHash: ZERO });
      this.text = Buffer.alloc(0);
    } else if (d.name === "write_text") {
      if (!s.open) refuse("NoOpenPage");
      if (d.index !== s.page.index) refuse("WrongPage");
      if (d.offset !== s.written) refuse("WrongOffset");
      if (d.bytes.length !== Math.min(CHUNK, s.page.textLen - s.written)) refuse("WrongChunk");
      this.text = Buffer.concat([this.text, d.bytes]);
      s.written += d.bytes.length;
      s.textHash = textHash(this.text);
    } else if (d.name === "close_page") {
      if (!s.open) refuse("NoOpenPage");
      if (d.index !== s.page.index) refuse("WrongPage");
      if (s.written !== s.page.textLen) refuse("TextIncomplete");
      this.pages.push({ header: s.page, text: this.text });
      Object.assign(s, { head: nextHead(s.head, s.page, s.textHash), pageCount: s.pageCount + 1, nextEntry: s.page.lastEntry + 1, recordHead: s.page.recordHead, textBytes: s.textBytes + s.page.textLen, last: s.page, lastTextHash: s.textHash, open: false, page: null, written: 0, textHash: ZERO });
    } else if (d.name === "abandon_page") {
      if (!s.open) refuse("NoOpenPage");
      if (d.index !== s.page.index) refuse("WrongPage");
      Object.assign(s, { open: false, page: null, written: 0, textHash: ZERO });
    } else refuse(`unexpected ${d.name}`);
  }
  async getAccountInfo() {
    return { data: this.account() };
  }
  async getLatestBlockhash() {
    return { blockhash: new PublicKey(crypto.createHash("sha256").update(`blockhash ${this.blockhashes++}`).digest()).toBase58(), lastValidBlockHeight: 1_000 };
  }
  async sendRawTransaction(raw) {
    assert.ok(raw.length <= 1232, `a transaction is ${raw.length} bytes`);
    const tx = Transaction.from(raw);
    assert.ok(tx.verifySignatures(), "signed by the recorder");
    const mine = tx.instructions.filter((i) => i.programId.equals(PROGRAM_ID));
    assert.strictEqual(mine.length, 1);
    assert.ok(mine[0].keys[0].pubkey.equals(this.recorder.publicKey) && mine[0].keys[0].isSigner);
    assert.ok(mine[0].keys[1].pubkey.equals(this.record) && mine[0].keys[1].isWritable);
    const d = decodeIx(mine[0].data);
    const how = this.fail.shift();
    if (how === "dropped") throw new Error("the transaction was dropped");
    this.apply(d);
    this.raw.push(raw.toString("base64"));
    this.sent.push(d.name);
    this.steps.push({ signature: `sig${++this.n}`, blockTime: 0, instruction: d });
    if (how === "lost") throw new Error("the answer was lost");
    return `sig${this.n}`;
  }
  async getSignatureStatuses(signatures) {
    this.asked += 1;
    return { value: signatures.map(() => (this.unseen ? null : { confirmationStatus: "confirmed", err: null })) };
  }
  async getBlockHeight() {
    return this.unseen ? 1_001 : 500;
  }
}

module.exports = { FakeSolana };
