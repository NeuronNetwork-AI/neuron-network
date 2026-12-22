// node --test apps/terminal/story/pages.test.cjs
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair, PublicKey, Transaction, ComputeBudgetProgram } = require("@solana/web3.js");
const pages = require("./pages.cjs");
const { Transcript, check } = require("../record/index.cjs");
const reading = require("../../../llm/pages-check.cjs");

const { Pages, CHUNK, ZERO } = pages;
const T0 = Date.parse("2026-12-06T00:49:41.000Z");
const hex = (b) => Buffer.from(b).toString("hex");

function tmp(name = "story.jsonl") {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "neuron-pages-")), name);
}

/** A record written the way the driver writes it, with a clock the test moves. */
function record() {
  const clock = { t: T0 };
  const file = tmp();
  const t = new Transcript(file, () => clock.t);
  let n = 97_930;
  const add = {
    start: () => t.add({ chain: 2, type: "start", genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B", program: "978xckFSj6EpdZwoG6Nr4y129MsqnTL9bGxCR9mubPfM", model: { name: "smollm2-360m-instruct", sha256: "b2cabb8a" }, system: "You write a story.", next: n + 1 }),
    chapter: (chapter, opening) => t.add({ chain: 2, type: "chapter", chapter, opening }),
    line: (who, line, extra = {}) => t.add({ chain: 2, type: "line", n: ++n, who, kind: "speech", question: "What happens next?", line, raw: line, seed: 7, slots: [n * 10, n * 10 + 3], promptTx: "tx", ...extra }),
    pass: (who) => t.add({ chain: 2, type: "pass", n: ++n, who, question: "Then what?", dropped: ["empty", "empty", "empty"], slots: [n * 10, n * 10 + 5] }),
  };
  return { file, clock, add, t, turn: () => n };
}

/** Two and a bit hours of story: 4 entries in the first hour, 3 in the second, 1 in the third. */
function threeHours() {
  const r = record();
  r.add.start();
  r.add.chapter(6088, "The next day,");
  r.add.line("narrator", "The friends went out to play.");
  r.clock.t += 60_000;
  r.add.line("lily", "Look at the stars!");
  r.clock.t = T0 + pages.HOUR_MS;
  r.add.line("ben", "Let us build a castle.");
  r.add.pass("max");
  r.add.line("max", "Woof!");
  r.clock.t = T0 + 2 * pages.HOUR_MS;
  r.add.line("narrator", "They all laughed.");
  return r;
}

/**
 * Solana with the record program on it, in memory: the same rules as
 * programs/neuron_record (tests/neuron_record.ts tests the real one). `fail` can make the
 * next sends go wrong: "lost" lands the transaction and then loses the answer, "dropped"
 * never lands it.
 */
class FakeSolana {
  constructor(recorder, id = 1) {
    this.recorder = recorder;
    this.record = pages.recordPda(id);
    this.state = { pageCount: 0, nextEntry: 0, recordHead: ZERO, head: ZERO, textBytes: 0, open: false, page: null, written: 0, textHash: ZERO, last: null, lastTextHash: ZERO };
    this.sent = [];
    // What landed, as a node's history gives it back (pages-check.cjs reads these).
    this.steps = [{ signature: "sig0", blockTime: 0, instruction: { name: "initialize", id, recorder: recorder.publicKey } }];
    this.fail = [];
    this.unseen = false;
    this.asked = 0;
    this.pages = [];
    this.text = Buffer.alloc(0);
    this.n = 0;
  }
  account() {
    const s = this.state;
    const blank = { index: 0, firstEntry: 0, lastEntry: 0, prevRecordHead: ZERO, recordHead: ZERO, firstTurn: 0, lastTurn: 0, lines: 0, chainSlot: 0, fromTs: 0, toTs: 0, textLen: 0 };
    const data = Buffer.alloc(pages.RECORD_LEN);
    pages.disc("x"); // (the account's own tag is checked below)
    require("crypto").createHash("sha256").update("account:StoryRecord").digest().copy(data, 0, 0, 8);
    this.recorder.publicKey.toBuffer().copy(data, 8);
    this.recorder.publicKey.toBuffer().copy(data, 40);
    data.writeBigUInt64LE(1n, 72);
    data.writeBigUInt64LE(BigInt(s.pageCount), 80);
    data.writeBigUInt64LE(BigInt(s.nextEntry), 88);
    s.recordHead.copy(data, 96);
    s.head.copy(data, 128);
    data.writeBigUInt64LE(BigInt(s.textBytes), 160);
    pages.headerBytes(s.last || blank).copy(data, 176);
    s.lastTextHash.copy(data, 312);
    data[344] = s.open ? 1 : 0;
    pages.headerBytes(s.page || blank).copy(data, 345);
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
      if (!(h.textLen > 0 && h.textLen <= pages.MAX_TEXT_LEN)) refuse("BadTextLength");
      Object.assign(s, { open: true, page: h, written: 0, textHash: ZERO });
      this.text = Buffer.alloc(0);
    } else if (d.name === "write_text") {
      if (!s.open) refuse("NoOpenPage");
      if (d.index !== s.page.index) refuse("WrongPage");
      if (d.offset !== s.written) refuse("WrongOffset");
      if (d.bytes.length !== Math.min(CHUNK, s.page.textLen - s.written)) refuse("WrongChunk");
      this.text = Buffer.concat([this.text, d.bytes]);
      s.written += d.bytes.length;
      s.textHash = pages.textHash(this.text);
    } else if (d.name === "close_page") {
      if (!s.open) refuse("NoOpenPage");
      if (d.index !== s.page.index) refuse("WrongPage");
      if (s.written !== s.page.textLen) refuse("TextIncomplete");
      this.pages.push({ header: s.page, text: this.text });
      Object.assign(s, { head: pages.nextHead(s.head, s.page, s.textHash), pageCount: s.pageCount + 1, nextEntry: s.page.lastEntry + 1, recordHead: s.page.recordHead, textBytes: s.textBytes + s.page.textLen, last: s.page, lastTextHash: s.textHash, open: false, page: null, written: 0, textHash: ZERO });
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
    return { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1_000 };
  }
  async sendRawTransaction(raw) {
    assert.ok(raw.length <= 1232, `a transaction is ${raw.length} bytes`);
    const tx = Transaction.from(raw);
    assert.ok(tx.verifySignatures(), "signed by the recorder");
    const mine = tx.instructions.filter((i) => i.programId.equals(pages.PROGRAM_ID));
    assert.strictEqual(mine.length, 1);
    assert.ok(mine[0].keys[0].pubkey.equals(this.recorder.publicKey) && mine[0].keys[0].isSigner);
    assert.ok(mine[0].keys[1].pubkey.equals(this.record) && mine[0].keys[1].isWritable);
    const d = pages.decodeIx(mine[0].data);
    const how = this.fail.shift();
    if (how === "dropped") throw new Error("the transaction was dropped");
    this.apply(d);
    this.sent.push(d.name);
    this.steps.push({ signature: `sig${++this.n}`, blockTime: 0, instruction: d });
    if (how === "lost") throw new Error("the answer was lost");
    return `sig${this.n}`;
  }
  // What Solana says about a transaction when asked. `unseen` makes it say nothing, as a
  // node that has fallen behind does; the blockhash then runs out.
  async getSignatureStatuses(signatures) {
    this.asked += 1;
    return { value: signatures.map(() => (this.unseen ? null : { confirmationStatus: "confirmed", err: null })) };
  }
  async getBlockHeight() {
    return this.unseen ? 1_001 : 500;
  }
}

function poster(file, clock, extra = {}) {
  const recorder = Keypair.generate();
  const solana = new FakeSolana(recorder);
  const said = [];
  const p = new Pages({ file, connection: solana, recorder, now: () => clock.t, say: (m) => said.push(m), pause: async () => {}, ...extra });
  return { p, solana, said, recorder };
}

test("each entry becomes one line of text, and only the story goes in", () => {
  assert.strictEqual(pages.textLine({ type: "start", chain: 2, genesis: "GEN", program: "PROG", model: { name: "m", sha256: "ff" }, system: "secret prompt", next: 97931 }), "S\t2\tGEN\tPROG\tm\tff\t97931");
  assert.strictEqual(pages.textLine({ type: "chapter", chapter: 6088, opening: "The next day,", sofar: "Earlier." }), "C\t6088\tThe next day,");
  const line = pages.textLine({ type: "line", n: 97931, who: "lily", line: "Look at\tthe\nstars!", raw: '"Look," says Lily.', question: "What does Lily say?", ask: { by: "WALLET", text: "a reader's question" }, promptTx: "TX", seed: 5 });
  assert.strictEqual(line, "L\t97931\tlily\tLook at the stars!");
  assert.strictEqual(pages.textLine({ type: "pass", n: 97932, who: "max", question: "Then what?" }), "P\t97932\tmax");
  // A visiting character speaks under its own name.
  assert.strictEqual(pages.textLine({ type: "line", n: 5, who: "guest", name: "Pip", line: "Hello!", guest: { wallet: "WALLET" } }), "L\t5\tPip\tHello!");
  assert.strictEqual(pages.textLine({ type: "later-kind", n: 1 }), "X\tlater-kind");
  assert.strictEqual(pages.textLine(null), "X\t");
  for (const hidden of ["WALLET", "reader's question", "secret prompt", "What does Lily say", "TX"]) assert.ok(!line.includes(hidden) && !pages.textLine({ type: "start", system: "secret prompt" }).includes(hidden));
});

test("a page's text reads back as the story", () => {
  const r = threeHours();
  const page = pages.cutPage(r.file, { index: 0, offset: 0 }, r.clock.t);
  assert.deepStrictEqual(pages.parseText(page.text), [
    { type: "start", chain: "2", genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B", program: "978xckFSj6EpdZwoG6Nr4y129MsqnTL9bGxCR9mubPfM", model: "smollm2-360m-instruct", sha256: "b2cabb8a", next: "97931" },
    { type: "chapter", chapter: 6088, opening: "The next day," },
    { type: "line", n: 97931, who: "narrator", line: "The friends went out to play." },
    { type: "line", n: 97932, who: "lily", line: "Look at the stars!" },
  ]);
});

test("the hashes are the program's (the same values are in its own tests)", () => {
  const text = Buffer.from(Array.from({ length: 2000 }, (_, i) => i % 251));
  const th = pages.textHash(text);
  assert.strictEqual(hex(th), "72be2ea4e6ab1b622b6faad9149aa547cbce61733a3a0a4739b1fc4112e44b99");
  const header = { index: 3, firstEntry: 100, lastEntry: 389, prevRecordHead: Buffer.alloc(32, 1), recordHead: Buffer.alloc(32, 2), firstTurn: 97931, lastTurn: 98200, lines: 270, chainSlot: 2107912, fromTs: 1796000000, toTs: 1796003599, textLen: 22307 };
  assert.strictEqual(hex(pages.nextHead(ZERO, header, th)), "1ec0be70d5bb318a1859535140381e16148fe22b8c165148ba5f7a1f041cd08d");
  assert.strictEqual(pages.headerBytes(header).length, 136);
  assert.deepStrictEqual(pages.parseHeader(pages.headerBytes(header)), header);
  // The hash of the first pieces only: what a page left open has on Solana.
  assert.strictEqual(hex(pages.textHash(text, 0)), hex(ZERO));
  assert.strictEqual(hex(pages.textHash(text, 1800)), hex(pages.textHash(text.subarray(0, 1800))));
  assert.notStrictEqual(hex(pages.textHash(text, 900)), hex(th));
});

test("the instructions are the ones the program's IDL names", () => {
  const idl = JSON.parse(fs.readFileSync(path.join(__dirname, "../../..", "packages", "sdk", "idl", "neuron_record.json"), "utf8"));
  assert.strictEqual(idl.address, pages.PROGRAM_ID.toBase58());
  for (const i of idl.instructions) assert.deepStrictEqual([...pages.disc(i.name)], i.discriminator, i.name);
  const constant = (name) => idl.constants.find((c) => c.name === name).value;
  assert.strictEqual(Number(constant("CHUNK")), CHUNK);
  assert.strictEqual(Number(constant("MAX_TEXT_LEN")), pages.MAX_TEXT_LEN);
  const record = idl.accounts.find((a) => a.name === "StoryRecord");
  assert.deepStrictEqual([...require("crypto").createHash("sha256").update("account:StoryRecord").digest().subarray(0, 8)], record.discriminator);
});

test("an instruction reads back as what was sent, and the biggest one fits a transaction", () => {
  const recorder = Keypair.generate();
  const record = pages.recordPda(1);
  const header = { index: 0, firstEntry: 0, lastEntry: 3, prevRecordHead: ZERO, recordHead: Buffer.alloc(32, 9), firstTurn: 1, lastTurn: 2, lines: 2, chainSlot: 44, fromTs: 10, toTs: 20, textLen: 1000 };
  assert.deepStrictEqual(pages.decodeIx(pages.ix.openPage(pages.PROGRAM_ID, record, recorder.publicKey, header).data), { name: "open_page", header });
  const piece = Buffer.alloc(CHUNK, 0x41);
  const write = pages.ix.writeText(pages.PROGRAM_ID, record, recorder.publicKey, 7, 1800, piece);
  assert.deepStrictEqual(pages.decodeIx(write.data), { name: "write_text", index: 7, offset: 1800, bytes: piece });
  assert.deepStrictEqual(pages.decodeIx(pages.ix.closePage(pages.PROGRAM_ID, record, recorder.publicKey, 7).data), { name: "close_page", index: 7 });
  assert.deepStrictEqual(pages.decodeIx(pages.ix.abandonPage(pages.PROGRAM_ID, record, recorder.publicKey, 7).data), { name: "abandon_page", index: 7 });
  assert.strictEqual(pages.decodeIx(Buffer.alloc(40)), null);
  // A full piece with a priority fee: under the 1,232 bytes a transaction may be.
  const tx = new Transaction({ feePayer: recorder.publicKey, blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 });
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 }), write);
  tx.sign(recorder);
  assert.ok(tx.serialize().length <= 1232, `${tx.serialize().length} bytes`);
});

test("the record's account is read by its offsets", () => {
  const recorder = Keypair.generate();
  const solana = new FakeSolana(recorder);
  solana.state.pageCount = 4;
  solana.state.nextEntry = 390;
  solana.state.recordHead = Buffer.alloc(32, 6);
  solana.state.head = Buffer.alloc(32, 7);
  solana.state.textBytes = 88_000;
  solana.state.open = true;
  solana.state.page = { index: 4, firstEntry: 390, lastEntry: 700, prevRecordHead: Buffer.alloc(32, 6), recordHead: Buffer.alloc(32, 8), firstTurn: 1, lastTurn: 9, lines: 300, chainSlot: 5, fromTs: 1, toTs: 2, textLen: 5000 };
  solana.state.written = 1800;
  solana.state.textHash = Buffer.alloc(32, 13);
  const s = pages.parseRecord(solana.account());
  assert.ok(s.recorder.equals(recorder.publicKey));
  assert.deepStrictEqual([s.id, s.pageCount, s.nextEntry, s.textBytes, s.open, s.written], [1, 4, 390, 88_000, true, 1800]);
  assert.deepStrictEqual(s.page, solana.state.page);
  assert.strictEqual(hex(s.recordHead), hex(Buffer.alloc(32, 6)));
  assert.strictEqual(hex(s.head), hex(Buffer.alloc(32, 7)));
  assert.strictEqual(hex(s.textHash), hex(Buffer.alloc(32, 13)));
  assert.throws(() => pages.parseRecord(Buffer.alloc(pages.RECORD_LEN)), /not a story's record/);
  assert.throws(() => pages.parseRecord(Buffer.alloc(10)), /bytes/);
});

test("every line of the file is an entry with a number, and a part-written one isn't", () => {
  const r = threeHours();
  fs.appendFileSync(r.file, "not json\n");
  fs.appendFileSync(r.file, '{"type":"line","n":1');
  const seen = [];
  pages.readEntries(r.file, { index: 0, offset: 0 }, (it) => seen.push(it));
  assert.strictEqual(seen.length, 9);
  assert.deepStrictEqual(seen.map((it) => it.index), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.strictEqual(seen[8].entry, null);
  // The hash of entry 7 is the record's own fingerprint before the two odd lines.
  assert.strictEqual(hex(seen[7].hash), r.t.head);
  assert.strictEqual(seen[1].entry.prev, hex(seen[0].hash));
  // Seeking counts lines without reading them, from the start or from a later place.
  const at3 = pages.seek(r.file, { index: 0, offset: 0 }, 3);
  assert.strictEqual(at3.offset, seen[2].end);
  assert.deepStrictEqual(pages.seek(r.file, at3, 5), { index: 5, offset: seen[4].end });
  assert.deepStrictEqual(pages.seek(r.file, at3, 1), { index: 1, offset: seen[0].end });
  assert.deepStrictEqual(pages.seek(r.file, at3, 9), { index: 9, offset: seen[8].end });
  assert.strictEqual(pages.seek(r.file, at3, 10), null);
  const from5 = [];
  pages.readEntries(r.file, pages.seek(r.file, at3, 5), (it) => from5.push(it.index) < 2);
  assert.deepStrictEqual(from5, [5, 6]);
});

test("a page is one clock hour of entries, cut once the hour is over", () => {
  const r = threeHours();
  const start = { index: 0, offset: 0 };
  const first = pages.cutPage(r.file, start, r.clock.t);
  assert.deepStrictEqual([first.header.firstEntry, first.header.lastEntry, first.header.lines, first.header.firstTurn, first.header.lastTurn], [0, 3, 2, 97_931, 97_932]);
  // The last block that wrote any of the page: the second line's.
  assert.strictEqual(first.header.chainSlot, 97_932 * 10 + 3);
  assert.strictEqual(first.header.fromTs, T0 / 1000);
  assert.strictEqual(first.header.toTs, T0 / 1000 + 60);
  assert.strictEqual(first.header.textLen, first.text.length);
  assert.strictEqual(first.next.index, 4);
  const second = pages.cutPage(r.file, first.next, r.clock.t);
  assert.deepStrictEqual([second.header.firstEntry, second.header.lastEntry, second.header.lines, second.header.firstTurn, second.header.lastTurn], [4, 6, 2, 97_933, 97_935]);
  // The fingerprint of a page's last entry is what the next entry names.
  let after = null;
  pages.readEntries(r.file, second.next, (it) => ((after = it.entry), false));
  assert.strictEqual(hex(second.header.recordHead), after.prev);
  // The third hour has one entry and isn't over: nothing is due until its end and a minute.
  const hourEnd = (Math.floor(r.clock.t / pages.HOUR_MS) + 1) * pages.HOUR_MS;
  assert.strictEqual(pages.cutPage(r.file, second.next, r.clock.t), null);
  assert.strictEqual(pages.cutPage(r.file, second.next, hourEnd + pages.GRACE_MS - 1), null);
  const third = pages.cutPage(r.file, second.next, hourEnd + pages.GRACE_MS);
  assert.deepStrictEqual([third.header.firstEntry, third.header.lastEntry, third.header.lines], [7, 7, 1]);
  assert.strictEqual(pages.cutPage(r.file, third.next, hourEnd + pages.GRACE_MS), null);
  // The same entries always give the same page.
  const again = pages.pageOfRange(r.file, start, 4, 6);
  assert.deepStrictEqual(again.header, second.header);
  assert.ok(again.text.equals(second.text));
  assert.strictEqual(pages.pageOfRange(r.file, start, 4, 20), null);
});

test("the pages on Solana are the whole file, in order, each one linked to the last", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  assert.strictEqual(await p.catchUp(), 2);
  assert.strictEqual(solana.state.pageCount, 2);
  assert.strictEqual(solana.state.nextEntry, 7);
  // Nothing more until the third hour is over.
  assert.strictEqual(await p.catchUp(), 0);
  r.clock.t = T0 + 3 * pages.HOUR_MS + pages.GRACE_MS;
  assert.strictEqual(await p.catchUp(), 1);
  assert.strictEqual(hex(solana.state.recordHead), check(r.file).head);
  // The text on Solana is the story, and the chain of pages is the one anyone can work out.
  const lines = solana.pages.flatMap((pg) => pages.parseText(pg.text)).filter((l) => l.type === "line");
  assert.deepStrictEqual(lines.map((l) => l.line), ["The friends went out to play.", "Look at the stars!", "Let us build a castle.", "Woof!", "They all laughed."]);
  let head = ZERO;
  for (const pg of solana.pages) head = pages.nextHead(head, pg.header, pages.textHash(pg.text));
  assert.strictEqual(hex(solana.state.head), hex(head));
  assert.deepStrictEqual(solana.pages.map((pg) => pg.header.index), [0, 1, 2]);
  assert.deepStrictEqual(p.info().last.entries, [7, 7]);
  assert.strictEqual(p.info().posted, 3);
});

test("a long page goes out in pieces of 900 bytes, in order", async () => {
  const r = record();
  r.add.start();
  for (let i = 0; i < 60; i++) r.add.line("narrator", `Line ${i}: ` + "the friends walked on and on. ".repeat(2));
  r.clock.t = T0 + pages.HOUR_MS;
  r.add.line("lily", "A new hour.");
  const log = tmp("pages.jsonl");
  const { p, solana } = poster(r.file, r.clock, { log });
  assert.strictEqual(await p.catchUp(), 1);
  const text = solana.pages[0].text;
  const pieces = Math.ceil(text.length / CHUNK);
  assert.ok(pieces > 4);
  assert.deepStrictEqual(solana.sent, ["open_page", ...Array(pieces).fill("write_text"), "close_page"]);
  const noted = JSON.parse(fs.readFileSync(log, "utf8").trim());
  assert.strictEqual(noted.page, 0);
  assert.strictEqual(noted.bytes, text.length);
  assert.strictEqual(noted.transactions.length, pieces + 2);
  assert.strictEqual(noted.textHash, hex(pages.textHash(text)));
  assert.strictEqual(noted.head, hex(solana.state.head));
});

test("a send that goes wrong is picked up from where Solana says the page is", async () => {
  const r = record();
  r.add.start();
  for (let i = 0; i < 60; i++) r.add.line("narrator", `Line ${i}: ` + "the friends walked on and on. ".repeat(2));
  r.clock.t = T0 + pages.HOUR_MS;
  r.add.line("lily", "A new hour.");
  const { p, solana } = poster(r.file, r.clock);
  // The open lands but its answer is lost; one piece never lands; another lands unseen.
  solana.fail = ["lost", undefined, "dropped", "lost"];
  assert.strictEqual(await p.catchUp(), 1);
  const whole = pages.cutPage(r.file, { index: 0, offset: 0 }, r.clock.t);
  assert.ok(solana.pages[0].text.equals(whole.text));
  assert.strictEqual(solana.sent.filter((n) => n === "open_page").length, 1);
  assert.strictEqual(solana.sent.filter((n) => n === "write_text").length, Math.ceil(whole.text.length / CHUNK));
});

test("a transaction Solana says nothing about is given up on, and the page carries on from the record", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  // The node answers no question about the transactions it took: each wait ends when the
  // blockhash has run out, and the record's account shows that the transaction landed.
  solana.unseen = true;
  await assert.rejects(p.send(pages.ix.abandonPage(pages.PROGRAM_ID, solana.record, p.recorder.publicKey, 0)), /NoOpenPage/);
  const before = solana.asked;
  assert.strictEqual(await p.catchUp(1), 1);
  assert.ok(solana.asked - before >= 5 * 3, "it kept asking until the blockhash ran out");
  assert.strictEqual(solana.state.pageCount, 1);
  // Nothing was sent twice: one open, one piece, one close.
  assert.deepStrictEqual(solana.sent, ["open_page", "write_text", "close_page"]);
  // A transaction that Solana took and then failed is said to have failed.
  solana.unseen = false;
  solana.getSignatureStatuses = async (sigs) => ({ value: sigs.map(() => ({ confirmationStatus: "confirmed", err: { InstructionError: [0, { Custom: 6003 }] } })) });
  const next = pages.cutPage(r.file, pages.seek(r.file, { index: 0, offset: 0 }, solana.state.nextEntry), r.clock.t);
  const header = { ...next.header, index: 1, prevRecordHead: solana.state.recordHead };
  await assert.rejects(p.send(pages.ix.openPage(pages.PROGRAM_ID, solana.record, p.recorder.publicKey, header)), /failed: .*6003/);
});

test("a page left open by a stop is finished by the next start", async () => {
  const r = record();
  r.add.start();
  for (let i = 0; i < 60; i++) r.add.line("narrator", `Line ${i}: ` + "the friends walked on and on. ".repeat(2));
  r.clock.t = T0 + pages.HOUR_MS;
  r.add.line("lily", "A new hour.");
  const first = poster(r.file, r.clock);
  // Six failures in a row end the attempt, three pieces in.
  first.solana.fail = [undefined, undefined, undefined, undefined, ...Array(12).fill("dropped")];
  await assert.rejects(first.p.catchUp());
  assert.strictEqual(first.solana.state.open, true);
  assert.strictEqual(first.solana.state.written, 3 * CHUNK);
  // A new driver, the same key and the same Solana: it sends only what is missing.
  first.solana.fail = [];
  first.solana.sent = [];
  const said = [];
  const second = new Pages({ file: r.file, connection: first.solana, recorder: first.recorder, now: () => r.clock.t, say: (m) => said.push(m), pause: async () => {} });
  assert.strictEqual(await second.catchUp(), 1);
  const whole = pages.cutPage(r.file, { index: 0, offset: 0 }, r.clock.t);
  assert.ok(first.solana.pages[0].text.equals(whole.text));
  assert.deepStrictEqual(first.solana.sent, [...Array(Math.ceil(whole.text.length / CHUNK) - 3).fill("write_text"), "close_page"]);
});

test("an open page that no longer matches the file is dropped and cut again", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  // Page 0 was opened with a header the file doesn't give for those entries.
  const wrong = pages.pageOfRange(r.file, { index: 0, offset: 0 }, 0, 1);
  solana.apply({ name: "open_page", header: { ...wrong.header, index: 0, prevRecordHead: ZERO, textLen: wrong.header.textLen + 5 } });
  assert.strictEqual(await p.catchUp(), 2);
  assert.deepStrictEqual(solana.sent.slice(0, 2), ["abandon_page", "open_page"]);
  assert.deepStrictEqual([solana.pages[0].header.firstEntry, solana.pages[0].header.lastEntry], [0, 3]);
});

test("an open page that does match the file is finished as it is", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  // Page 0 was opened over the first two entries only: a shorter page, but a true one.
  const short = pages.pageOfRange(r.file, { index: 0, offset: 0 }, 0, 1);
  solana.apply({ name: "open_page", header: { ...short.header, index: 0, prevRecordHead: ZERO } });
  assert.strictEqual(await p.catchUp(), 3);
  assert.ok(!solana.sent.includes("abandon_page"));
  assert.deepStrictEqual(solana.pages.map((pg) => [pg.header.firstEntry, pg.header.lastEntry]), [[0, 1], [2, 3], [4, 6]]);
});

test("a file that isn't the one Solana has the start of is refused", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  assert.strictEqual(await p.catchUp(1), 1);
  // Another story with as many entries: entry 4 doesn't name the hash the page ended on.
  const other = threeHours();
  fs.appendFileSync(other.file, "");
  const lines = fs.readFileSync(other.file, "utf8").split("\n");
  lines[4] = lines[4].replace(/"prev":"[0-9a-f]{64}"/, `"prev":"${"ab".repeat(32)}"`);
  fs.writeFileSync(other.file, lines.join("\n"));
  const q = new Pages({ file: other.file, connection: solana, recorder: p.recorder, now: () => other.clock.t, say: () => {} });
  await assert.rejects(q.catchUp(), /doesn't follow what Solana has/);
  assert.strictEqual(solana.state.pageCount, 1);
  // And a key that isn't the record's recorder sends nothing.
  const stranger = new Pages({ file: r.file, connection: solana, recorder: Keypair.generate(), now: () => r.clock.t, say: () => {} });
  await assert.rejects(stranger.catchUp(), /the record's recorder is/);
});

test("a file shorter than what Solana has is said, not passed over", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  assert.strictEqual(await p.catchUp(), 2);
  // The volume was lost and the story began a new file.
  const fresh = record();
  fresh.add.start();
  const q = new Pages({ file: fresh.file, connection: solana, recorder: p.recorder, now: () => r.clock.t, say: () => {}, pause: async () => {} });
  await assert.rejects(q.catchUp(), /holds fewer than the 7 entries Solana already has/);
  // No file at all yet: nothing to do, and nothing wrong.
  const none = new Pages({ file: path.join(path.dirname(fresh.file), "missing.jsonl"), connection: solana, recorder: p.recorder, now: () => r.clock.t, say: () => {} });
  assert.strictEqual(await none.catchUp(), 0);
});

/** A copy of `file` with `from` changed to `to` wherever it stands. */
function forged(file, from, to) {
  const copy = tmp("forged.jsonl");
  const text = fs.readFileSync(file, "utf8");
  assert.ok(text.includes(from));
  fs.writeFileSync(copy, text.split(from).join(to));
  return copy;
}

test("read back from the transactions alone, the pages are the file's and end on the account's fingerprint", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  r.clock.t = T0 + 3 * pages.HOUR_MS + pages.GRACE_MS;
  assert.strictEqual(await p.catchUp(), 3);
  const back = reading.checkSteps(solana.steps, solana.state, r.file);
  assert.deepStrictEqual(back.problems, []);
  assert.strictEqual(back.whole, true);
  assert.strictEqual(back.unchecked, false);
  assert.deepStrictEqual(back.pages.map((pg) => pg.header.index), [0, 1, 2]);
  assert.strictEqual(hex(back.pages[2].head), hex(solana.state.head));
  assert.deepStrictEqual(reading.checkSteps(solana.steps, solana.state).problems, []);
  // One word changed in the file: the page that holds it no longer matches.
  const bad = reading.checkSteps(solana.steps, solana.state, forged(r.file, "Look at the stars!", "Look at the moon!"));
  assert.ok(bad.problems.some((m) => m.startsWith("page 0:")), bad.problems.join("; "));
  // A piece of text that never reached the program doesn't add up to the account.
  const cut = solana.steps.filter((s, i) => i !== 2);
  assert.ok(reading.checkSteps(cut, solana.state).problems.length > 0);
});

test("a node that has lost the record's first transactions: its pages are checked, and the file checks the account", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  r.clock.t = T0 + 3 * pages.HOUR_MS + pages.GRACE_MS;
  assert.strictEqual(await p.catchUp(), 3);
  // The history starts in the middle of the first page.
  const recent = solana.steps.slice(3);
  assert.strictEqual(recent[0].instruction.name, "close_page");
  const back = reading.checkSteps(recent, solana.state, r.file);
  assert.deepStrictEqual(back.problems, []);
  assert.strictEqual(back.whole, false);
  assert.strictEqual(back.unchecked, false);
  assert.deepStrictEqual(back.pages.map((pg) => pg.header.index), [1, 2]);
  // Without the file nothing is found wrong, and the account's fingerprint isn't checked.
  const bare = reading.checkSteps(recent, solana.state);
  assert.deepStrictEqual(bare.problems, []);
  assert.strictEqual(bare.unchecked, true);
  // A change in a page the node no longer has is caught through the account's fingerprint.
  const early = reading.checkSteps(recent, solana.state, forged(r.file, "Look at the stars!", "Look at the moon!"));
  assert.ok(early.problems.some((m) => m.includes("fingerprint of the pages")), early.problems.join("; "));
  assert.ok(!early.problems.some((m) => m.startsWith("page 2:")));
  // A change in a page it does have is caught in that page too.
  const late = reading.checkSteps(recent, solana.state, forged(r.file, "They all laughed.", "They all cried."));
  assert.ok(late.problems.some((m) => m.startsWith("page 2:")), late.problems.join("; "));
  // A node with none of the record's history left: the file alone checks the account.
  assert.deepStrictEqual(reading.checkSteps([], solana.state, r.file).problems, []);
  assert.strictEqual(reading.checkSteps([], solana.state).unchecked, true);
  assert.ok(reading.checkSteps([], solana.state, forged(r.file, "Woof!", "Meow!")).problems.length > 0);
});

test("the account is checked against the file as far as its pages go, and no further", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  // Two pages are on Solana; the file already holds the start of the third hour.
  assert.strictEqual(await p.catchUp(), 2);
  assert.deepStrictEqual(reading.accountAgainstFile(solana.state, r.file), []);
  // More of the story in the file changes nothing.
  r.clock.t = T0 + 2 * pages.HOUR_MS + 60_000;
  r.add.line("lily", "And then they went home.");
  assert.deepStrictEqual(reading.accountAgainstFile(solana.state, r.file), []);
  // A file that stops before the account's pages do.
  const short = tmp("short.jsonl");
  fs.writeFileSync(short, fs.readFileSync(r.file, "utf8").split("\n").slice(0, 5).join("\n") + "\n");
  assert.match(reading.accountAgainstFile(solana.state, short).join("; "), /the file holds 5 entries|don't end where/);
  // The file's fingerprint before an entry is the hash of the entry before it.
  assert.strictEqual(hex(reading.headBefore(r.file, 0)), hex(ZERO));
  assert.strictEqual(hex(reading.headBefore(r.file, 7)), hex(solana.state.recordHead));
  assert.strictEqual(reading.headBefore(r.file, 99), null);
});

test("on its timer it posts what is due, says what is wrong once, and carries on", async () => {
  const r = threeHours();
  const said = [];
  const { p, solana } = poster(r.file, r.clock, { say: (m) => said.push(m) });
  const until = async (ok) => {
    for (let i = 0; i < 400 && !ok(); i++) await new Promise((res) => setTimeout(res, 5));
    assert.ok(ok(), "it didn't happen in two seconds");
  };
  // Solana is down at first: every send fails, and the failure is said once, not every look.
  solana.fail = Array(40).fill("dropped");
  p.start(5, 2);
  await until(() => p.info().problem);
  assert.match(p.info().problem, /dropped/);
  await until(() => solana.fail.length === 0);
  await until(() => p.info().posted === 2);
  p.stop();
  assert.strictEqual(p.info().problem, null);
  assert.strictEqual(said.filter((m) => /dropped/.test(m)).length, 1);
  assert.deepStrictEqual(p.info().last.entries, [4, 6]);
  assert.strictEqual(p.info().record, pages.recordPda(1).toBase58());
  assert.strictEqual(solana.state.pageCount, 2);
});

test("a key can be a file or the key itself, and an address is logged without its key", () => {
  const kp = Keypair.generate();
  const file = tmp("key.json");
  fs.writeFileSync(file, JSON.stringify([...kp.secretKey]));
  assert.ok(pages.loadKey(file).publicKey.equals(kp.publicKey));
  assert.ok(pages.loadKey(JSON.stringify([...kp.secretKey])).publicKey.equals(kp.publicKey));
  assert.strictEqual(pages.hostOf("https://devnet.helius-rpc.com/?api-key=SECRET"), "devnet.helius-rpc.com");
  assert.ok(pages.recordPda(1) instanceof PublicKey && !pages.recordPda(1).equals(pages.recordPda(2)));
});
