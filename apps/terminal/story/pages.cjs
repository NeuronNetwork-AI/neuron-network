// The story on Solana, a page an hour.
//
// The driver keeps the whole story in one file that only grows, each entry naming the sha256
// of the one before (transcript.cjs). This posts that file to Solana as pages, through the
// `neuron_record` program (programs/neuron_record): about once an hour, the entries written
// since the last page become the next one.
//
// A page says which entries it holds, their turns, the file's fingerprint at its last entry,
// and carries the lines themselves as text, sent as transaction data in pieces of 900 bytes.
// The program takes a page only if it follows the last one exactly (the next number, the next
// entry, the fingerprint the last page ended on), hashes the text as it arrives, and folds
// every closed page into one hash that stays in the record's account.
//
// Everything in a page comes from the file, so anyone with a copy of the file can work out the
// same pages (pages-check.cjs does, from Solana's own history).
//
// What goes into the text: for each entry one line, tab-separated.
//
//   S  chain  genesis  program  model name  model sha256  next turn     the driver started
//   C  chapter  opening                                                 a chapter began
//   L  turn  who  line                                                  a line of the story
//   P  turn  who                                                        a turn that gave no line
//   X  type                                                             anything newer
//
// A line is the text readers saw. What the model was asked, a reader's own question and
// wallet, seeds and transactions stay in the file; the page carries the file's fingerprint.
//
//   node apps/terminal/story/pages.cjs --record story.jsonl --rpc http://127.0.0.1:8899 --key recorder.json
//       [--id 1] [--program <address>] [--log pages.jsonl] [--max-pages N]
//
// posts every page that is due and stops. The terminal runs the same thing on a timer
// (STORY_PAGES). Before the first page, the record has to be started, once, by the key that
// can upgrade the program, naming the key that will post (the recorder):
//
//   node apps/terminal/story/pages.cjs init --rpc <URL> --admin upgrade-authority.json --recorder <address>
//       [--id 1] [--program <address>]

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { PublicKey, Keypair, Connection, Transaction, TransactionInstruction, SystemProgram, ComputeBudgetProgram } = require("@solana/web3.js");

const PROGRAM_ID = new PublicKey("B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T");
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
// The program's constants (programs/neuron_record/src/constants.rs).
const CHUNK = 900;
const MAX_TEXT_LEN = 1 << 20;
const TEXT_DOMAIN = Buffer.from("neuron-record-text-v1");
const PAGE_DOMAIN = Buffer.from("neuron-record-page-v1");
const RECORD_SEED = Buffer.from("record");
const HEADER_LEN = 136;
const RECORD_LEN = 550;
const HOUR_MS = 3_600_000;
// How long after an hour ends its page is cut, if no later entry has shown it's over.
const GRACE_MS = 60_000;
// Waiting for a transaction: how often Solana is asked about it, and the longest wait.
const SEND_LOOK_MS = 400;
const SEND_WAIT_MS = 120_000;
const READ_CHUNK = 1 << 20;
const ZERO = Buffer.alloc(32);

const sha256 = (...parts) => {
  const h = crypto.createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- the text of a page

/** A field of a text line: tabs and line breaks become a space, so a line stays a line. */
const field = (v) => (v === undefined || v === null ? "" : String(v).replace(/[\t\r\n]+/g, " "));

/** An entry of the record as its line of a page's text (no line break at the end). */
function textLine(e) {
  if (!e || typeof e !== "object") return "X\t";
  switch (e.type) {
    case "start":
      return ["S", e.chain, e.genesis, e.program, e.model && e.model.name, e.model && e.model.sha256, e.next].map(field).join("\t");
    case "chapter":
      return ["C", e.chapter, e.opening].map(field).join("\t");
    // `name` is the speaker's on a visiting character's own line; the cast go by `who`.
    case "line":
      return ["L", e.n, e.name || e.who, e.line].map(field).join("\t");
    case "pass":
      return ["P", e.n, e.name || e.who].map(field).join("\t");
    default:
      return ["X", e.type].map(field).join("\t");
  }
}

/** A page's text read back: what each line says. */
function parseText(text) {
  const out = [];
  for (const line of text.toString("utf8").split("\n")) {
    if (!line) continue;
    const f = line.split("\t");
    if (f[0] === "S") out.push({ type: "start", chain: f[1], genesis: f[2], program: f[3], model: f[4], sha256: f[5], next: f[6] });
    else if (f[0] === "C") out.push({ type: "chapter", chapter: Number(f[1]), opening: f[2] });
    else if (f[0] === "L") out.push({ type: "line", n: Number(f[1]), who: f[2], line: f.slice(3).join("\t") });
    else if (f[0] === "P") out.push({ type: "pass", n: Number(f[1]), who: f[2] });
    else out.push({ type: "other", what: f[1] || "" });
  }
  return out;
}

/** The hash of a page's text as the program takes it: 32 zero bytes, then each piece of
 *  `CHUNK` bytes folded in, in order. `upTo` stops after that many bytes (a whole number of
 *  pieces, or all of it). */
function textHash(text, upTo = text.length) {
  let h = ZERO;
  for (let at = 0; at < upTo; at += CHUNK) h = sha256(TEXT_DOMAIN, h, text.subarray(at, Math.min(at + CHUNK, text.length)));
  return h;
}

// ---------------------------------------------------------------- page headers

const u32 = (v) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(Number(v));
  return b;
};
const u64 = (v) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(v));
  return b;
};
const i64 = (v) => {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(v));
  return b;
};

/** A header's 136 bytes, as the program serializes and hashes it. Numbers that can pass 2^53
 *  (none do in practice) may be BigInt. */
function headerBytes(h) {
  const out = Buffer.concat([u64(h.index), u64(h.firstEntry), u64(h.lastEntry), h.prevRecordHead, h.recordHead, u64(h.firstTurn), u64(h.lastTurn), u32(h.lines), u64(h.chainSlot), i64(h.fromTs), i64(h.toTs), u32(h.textLen)]);
  if (out.length !== HEADER_LEN) throw new Error(`a page header is ${HEADER_LEN} bytes, got ${out.length}`);
  return out;
}

function parseHeader(b, at = 0) {
  const n = (o) => Number(b.readBigUInt64LE(at + o));
  return {
    index: n(0),
    firstEntry: n(8),
    lastEntry: n(16),
    prevRecordHead: Buffer.from(b.subarray(at + 24, at + 56)),
    recordHead: Buffer.from(b.subarray(at + 56, at + 88)),
    firstTurn: n(88),
    lastTurn: n(96),
    lines: b.readUInt32LE(at + 104),
    chainSlot: n(108),
    fromTs: Number(b.readBigInt64LE(at + 116)),
    toTs: Number(b.readBigInt64LE(at + 124)),
    textLen: b.readUInt32LE(at + 132),
  };
}

/** The chain of pages after one more: what the program keeps as the record's `head`. */
const nextHead = (prev, header, hash) => sha256(PAGE_DOMAIN, prev, headerBytes(header), hash);

// ---------------------------------------------------------------- reading the file

/**
 * Calls `fn({ entry, hash, index, end })` for each whole line of the record at `file`, from
 * where `cursor` ({ index, offset }: that entry starts at that byte) points, until `fn`
 * returns false or the file ends. Every line of the file is an entry and has a number, from
 * 0, whether or not it reads as JSON (`entry` is then null): what `check` in transcript.cjs
 * counts. `hash` is the sha256 of the line's bytes and `end` the byte after its line break.
 */
function readEntries(file, cursor, fn) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    let at = cursor.offset;
    let index = cursor.index;
    let rest = Buffer.alloc(0);
    let restAt = at;
    while (at < size) {
      const buf = Buffer.alloc(Math.min(READ_CHUNK, size - at));
      const got = fs.readSync(fd, buf, 0, buf.length, at);
      if (!got) break;
      at += got;
      const data = rest.length ? Buffer.concat([rest, buf.subarray(0, got)]) : buf.subarray(0, got);
      let from = 0;
      for (let nl; (nl = data.indexOf(10, from)) >= 0; from = nl + 1) {
        const raw = data.subarray(from, nl);
        let entry = null;
        try {
          entry = JSON.parse(raw.toString("utf8"));
        } catch (_) {}
        if (!entry || typeof entry !== "object") entry = null;
        if (fn({ entry, hash: sha256(raw), index, end: restAt + nl + 1 }) === false) return;
        index += 1;
      }
      rest = Buffer.from(data.subarray(from));
      restAt += from;
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** Where entry `index` starts in `file`, going on from `cursor` (an entry at or before it).
 *  Null if the file doesn't hold that many entries yet. Lines are only counted, not read. */
function seek(file, cursor, index) {
  if (cursor.index > index) cursor = { index: 0, offset: 0 };
  if (cursor.index === index) return cursor;
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    let at = cursor.offset;
    let n = cursor.index;
    const buf = Buffer.alloc(READ_CHUNK);
    while (at < size) {
      const got = fs.readSync(fd, buf, 0, Math.min(READ_CHUNK, size - at), at);
      if (!got) break;
      for (let from = 0, nl; (nl = buf.subarray(0, got).indexOf(10, from)) >= 0; from = nl + 1) {
        n += 1;
        if (n === index) return { index, offset: at + nl + 1 };
      }
      at += got;
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

const hourOf = (e) => {
  const t = e ? Date.parse(e.at) : NaN;
  return Number.isFinite(t) ? Math.floor(t / HOUR_MS) : null;
};
const secondsOf = (e) => {
  const t = e ? Date.parse(e.at) : NaN;
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
};

/**
 * A page built from consecutive entries ({ entry, hash, index }): its header (without the
 * page number and the fingerprint before it, which the record's state on Solana gives) and
 * its text.
 */
function buildPage(items) {
  const lines = items.map((it) => textLine(it.entry));
  const text = Buffer.from(lines.join("\n") + "\n", "utf8");
  const turns = items.filter((it) => it.entry && (it.entry.type === "line" || it.entry.type === "pass") && Number.isSafeInteger(it.entry.n) && it.entry.n >= 0).map((it) => it.entry.n);
  const slots = items.map((it) => (it.entry && Array.isArray(it.entry.slots) ? Number(it.entry.slots[it.entry.slots.length - 1]) : 0)).filter((s) => Number.isSafeInteger(s) && s > 0);
  const dated = items.filter((it) => secondsOf(it.entry) > 0);
  return {
    header: {
      firstEntry: items[0].index,
      lastEntry: items[items.length - 1].index,
      recordHead: items[items.length - 1].hash,
      firstTurn: turns.length ? turns[0] : 0,
      lastTurn: turns.length ? turns[turns.length - 1] : 0,
      lines: items.filter((it) => it.entry && it.entry.type === "line").length,
      chainSlot: slots.length ? Math.max(...slots) : 0,
      fromTs: dated.length ? secondsOf(dated[0].entry) : 0,
      toTs: dated.length ? secondsOf(dated[dated.length - 1].entry) : 0,
      textLen: text.length,
    },
    text,
  };
}

/**
 * The next page of the record at `file`, starting at entry `cursor.index`, if one is due at
 * `now`: the entries of one clock hour (UTC, by the time the driver wrote them). The hour is
 * over once a later entry belongs to a later hour, or `GRACE_MS` after its end. A page also
 * stops where its text would pass `MAX_TEXT_LEN`. Gives { header, text, next } (`next`: the
 * cursor after the page), or null if nothing is due yet.
 */
function cutPage(file, cursor, now) {
  const items = [];
  let hour = null;
  let bytes = 0;
  let over = false;
  let next = null;
  readEntries(file, cursor, (it) => {
    const h = hourOf(it.entry);
    const len = Buffer.byteLength(textLine(it.entry)) + 1;
    if (items.length && ((h !== null && hour !== null && h > hour) || bytes + len > MAX_TEXT_LEN)) {
      over = true;
      return false;
    }
    if (len > MAX_TEXT_LEN) throw new Error(`entry ${it.index} of ${file} is too long for a page`);
    if (hour === null) hour = h;
    items.push(it);
    bytes += len;
    next = { index: it.index + 1, offset: it.end };
  });
  if (!items.length) return null;
  // No later entry yet: the hour is over when the clock says so. Entries without a time
  // (there are none) would wait for a later entry.
  if (!over && !(hour !== null && now >= (hour + 1) * HOUR_MS + GRACE_MS)) return null;
  return { ...buildPage(items), next };
}

/** The page that holds exactly entries `first` to `last` of `file`, or null if the file
 *  doesn't hold them all. */
function pageOfRange(file, cursor, first, last) {
  const start = seek(file, cursor, first);
  if (!start) return null;
  const items = [];
  let next = null;
  readEntries(file, start, (it) => {
    items.push(it);
    next = { index: it.index + 1, offset: it.end };
    return it.index < last;
  });
  if (items.length !== last - first + 1) return null;
  return { ...buildPage(items), next, start };
}

// ---------------------------------------------------------------- the program

const disc = (name) => sha256(`global:${name}`).subarray(0, 8);
const ACCOUNT_DISC = sha256("account:StoryRecord").subarray(0, 8);

const recordPda = (id, programId = PROGRAM_ID) => PublicKey.findProgramAddressSync([RECORD_SEED, u64(id)], programId)[0];
const programDataOf = (programId = PROGRAM_ID) => PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER)[0];

/** The record's account, read by its documented offsets (programs/neuron_record/src/state). */
function parseRecord(data) {
  if (!data || data.length < RECORD_LEN) throw new Error(`the record's account is ${data ? data.length : 0} bytes, expected ${RECORD_LEN}`);
  if (!data.subarray(0, 8).equals(ACCOUNT_DISC)) throw new Error("that account is not a story's record");
  const n = (o) => Number(data.readBigUInt64LE(o));
  return {
    admin: new PublicKey(data.subarray(8, 40)),
    recorder: new PublicKey(data.subarray(40, 72)),
    id: n(72),
    pageCount: n(80),
    nextEntry: n(88),
    recordHead: Buffer.from(data.subarray(96, 128)),
    head: Buffer.from(data.subarray(128, 160)),
    textBytes: n(160),
    lastPostedAt: Number(data.readBigInt64LE(168)),
    last: parseHeader(data, 176),
    lastTextHash: Buffer.from(data.subarray(312, 344)),
    open: data[344] !== 0,
    page: parseHeader(data, 345),
    written: data.readUInt32LE(481),
    textHash: Buffer.from(data.subarray(485, 517)),
  };
}

const recorderIx = (programId, record, recorder, data) =>
  new TransactionInstruction({
    programId,
    keys: [
      { pubkey: recorder, isSigner: true, isWritable: false },
      { pubkey: record, isSigner: false, isWritable: true },
    ],
    data,
  });

const ix = {
  /** `admin` must be the program's upgrade authority; it pays for the record's account. */
  initialize: (programId, admin, id, recorder) =>
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: admin, isSigner: true, isWritable: true },
        { pubkey: recordPda(id, programId), isSigner: false, isWritable: true },
        { pubkey: programId, isSigner: false, isWritable: false },
        { pubkey: programDataOf(programId), isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([disc("initialize"), u64(id), recorder.toBuffer()]),
    }),
  openPage: (programId, record, recorder, header) => recorderIx(programId, record, recorder, Buffer.concat([disc("open_page"), headerBytes(header)])),
  writeText: (programId, record, recorder, index, offset, bytes) => recorderIx(programId, record, recorder, Buffer.concat([disc("write_text"), u64(index), u32(offset), u32(bytes.length), bytes])),
  closePage: (programId, record, recorder, index) => recorderIx(programId, record, recorder, Buffer.concat([disc("close_page"), u64(index)])),
  abandonPage: (programId, record, recorder, index) => recorderIx(programId, record, recorder, Buffer.concat([disc("abandon_page"), u64(index)])),
};

const NAMES = ["initialize", "open_page", "write_text", "close_page", "abandon_page", "set_recorder", "propose_admin", "accept_admin"];
const BY_DISC = new Map(NAMES.map((n) => [disc(n).toString("hex"), n]));

/** An instruction of the program read back: its name and what it carried. Null if it isn't
 *  one of the program's. */
function decodeIx(data) {
  const name = BY_DISC.get(Buffer.from(data.subarray(0, 8)).toString("hex"));
  if (!name) return null;
  const b = data.subarray(8);
  if (name === "open_page") return b.length >= HEADER_LEN ? { name, header: parseHeader(b) } : null;
  if (name === "write_text") {
    if (b.length < 16) return null;
    const len = b.readUInt32LE(12);
    return b.length >= 16 + len ? { name, index: Number(b.readBigUInt64LE(0)), offset: b.readUInt32LE(8), bytes: Buffer.from(b.subarray(16, 16 + len)) } : null;
  }
  if (name === "close_page" || name === "abandon_page") return b.length >= 8 ? { name, index: Number(b.readBigUInt64LE(0)) } : null;
  if (name === "initialize") return b.length >= 40 ? { name, id: Number(b.readBigUInt64LE(0)), recorder: new PublicKey(b.subarray(8, 40)) } : null;
  return { name };
}

// ---------------------------------------------------------------- posting

/** A keypair from a file's path or from the key itself (a JSON array of 64 numbers). */
function loadKey(value) {
  const text = value.trim().startsWith("[") ? value : fs.readFileSync(value, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(text)));
}

/** A URL without what might be a key: its host only. */
const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch (_) {
    return "(an address that isn't a URL)";
  }
};

class Pages {
  /**
   * `file`: the record of the story. `connection`: Solana. `recorder`: the key the record's
   * account names as its recorder; it pays the fees. `log`: where each posted page is noted
   * (one JSON line each), or null. `priority`: a priority fee in micro-lamports per compute
   * unit, or 0 for none. `pause`: how to wait (the tests don't).
   */
  constructor({ file, connection, recorder, id = 1, programId = PROGRAM_ID, log = null, now = Date.now, priority = 0, say = (m) => console.error(m), pause = sleep }) {
    this.file = file;
    this.connection = connection;
    this.recorder = recorder;
    this.id = id;
    this.programId = programId;
    this.record = recordPda(id, programId);
    this.log = log;
    this.now = now;
    this.priority = priority;
    this.say = say;
    // How it waits before looking at Solana again after a send went wrong.
    this.pause = pause;
    // Where the next page starts in the file, kept so the file isn't read from its start.
    this.cursor = { index: 0, offset: 0 };
    this.posted = 0;
    this.last = null;
    this.problem = null;
    this.busy = false;
    this.timer = null;
  }

  /** The record's account as Solana has it now, or null if there's none. */
  async state() {
    const account = await this.connection.getAccountInfo(this.record, "confirmed");
    return account ? parseRecord(account.data) : null;
  }

  /**
   * Sends one instruction and waits until Solana has confirmed it. It looks the transaction
   * up itself and opens no websocket: a node's websocket can go quiet, and the wait must
   * always end. It ends when the transaction is confirmed, when it failed, when its blockhash
   * has run out, or after `SEND_WAIT_MS`. A throw doesn't say the transaction didn't land:
   * `step` reads the record again to find out.
   */
  async send(instruction) {
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: this.recorder.publicKey, blockhash, lastValidBlockHeight });
    if (this.priority) tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: this.priority }));
    tx.add(instruction);
    tx.sign(this.recorder);
    const signature = await this.connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 5 });
    const began = Date.now();
    for (let look = 1; ; look++) {
      const status = (await this.connection.getSignatureStatuses([signature])).value[0];
      if (status && status.err) throw new Error(`transaction ${signature} failed: ${JSON.stringify(status.err)}`);
      if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) return signature;
      if (Date.now() - began > SEND_WAIT_MS) throw new Error(`transaction ${signature} wasn't confirmed in ${SEND_WAIT_MS / 1000} seconds`);
      // Past this height the network no longer takes it.
      if (look % 5 === 0 && (await this.connection.getBlockHeight("confirmed")) > lastValidBlockHeight) throw new Error(`transaction ${signature} ran out of time before it was confirmed`);
      await this.pause(SEND_LOOK_MS);
    }
  }

  /**
   * Posts one page, or finishes one that was left open: reads where the record stands on
   * Solana and does the next thing it needs, until that page is closed. Gives the closed
   * page's header, or null if no page is due. Throws if Solana can't be reached or refuses;
   * calling it again carries on from wherever it got to.
   */
  async step() {
    let state = await this.state();
    if (!state) throw new Error(`no record ${this.record.toBase58()} on Solana yet (it has to be started first)`);
    if (!state.recorder.equals(this.recorder.publicKey)) throw new Error(`the record's recorder is ${state.recorder.toBase58()}, this key is ${this.recorder.publicKey.toBase58()}`);
    if (!fs.existsSync(this.file)) return null;

    let page;
    if (state.open) {
      // A page was left open (a stop in the middle of one). The same entries give the same
      // page, so it carries on from the text that already arrived. If they don't any more,
      // the page is dropped and cut again.
      page = pageOfRange(this.file, this.cursor, state.page.firstEntry, state.page.lastEntry);
      const header = page && { ...page.header, index: state.page.index, prevRecordHead: state.page.prevRecordHead };
      const same = header && headerBytes(header).equals(headerBytes(state.page)) && textHash(page.text, state.written).equals(state.textHash);
      if (!same) {
        this.say(`pages: page ${state.page.index} was left open and no longer matches the file; starting it again`);
        await this.send(ix.abandonPage(this.programId, this.record, this.recorder.publicKey, state.page.index));
        return this.step();
      }
      page.header = header;
    } else {
      const start = seek(this.file, this.cursor, state.nextEntry);
      // Solana already has more entries than this file holds: it isn't the file (or not all
      // of it) that the pages so far were cut from.
      if (!start) throw new Error(`${this.file} holds fewer than the ${state.nextEntry} entries Solana already has`);
      this.cursor = start;
      page = cutPage(this.file, start, this.now());
      if (!page) return null;
      page.header = { ...page.header, index: state.pageCount, prevRecordHead: state.recordHead };
      // The file must be the one Solana has the start of: its entry here names the
      // fingerprint the last page ended on.
      let first = null;
      readEntries(this.file, start, (it) => {
        first = it.entry;
        return false;
      });
      const prev = first && typeof first.prev === "string" ? Buffer.from(first.prev, "hex") : ZERO;
      if (!prev.equals(state.recordHead)) throw new Error(`entry ${state.nextEntry} of ${this.file} doesn't follow what Solana has (it names ${prev.toString("hex")}, the last page ended on ${state.recordHead.toString("hex")})`);
    }

    const { header, text } = page;
    const signatures = [];
    const began = this.now();
    let failures = 0;
    for (;;) {
      try {
        if (!state.open && state.pageCount > header.index) break;
        if (!state.open) {
          signatures.push(await this.send(ix.openPage(this.programId, this.record, this.recorder.publicKey, header)));
          state = { ...state, open: true, page: header, written: 0 };
        } else if (state.written < header.textLen) {
          const piece = text.subarray(state.written, Math.min(state.written + CHUNK, header.textLen));
          signatures.push(await this.send(ix.writeText(this.programId, this.record, this.recorder.publicKey, header.index, state.written, piece)));
          state = { ...state, written: state.written + piece.length };
        } else {
          signatures.push(await this.send(ix.closePage(this.programId, this.record, this.recorder.publicKey, header.index)));
          break;
        }
        failures = 0;
      } catch (e) {
        // What was sent may or may not have landed: Solana's account says which.
        failures += 1;
        if (failures > 5) throw e;
        await this.pause(500 * failures);
        const seen = await this.state();
        if (!seen) throw e;
        if (seen.open && !headerBytes(seen.page).equals(headerBytes(header))) throw new Error(`another page is open on the record (page ${seen.page.index}); leaving it alone`);
        state = seen;
      }
    }

    // The close is confirmed; a node that is a moment behind may not show it yet.
    let closed = await this.state();
    for (let tries = 0; (!closed || closed.pageCount <= header.index) && tries < 10; tries++) {
      await this.pause(1_000);
      closed = await this.state();
    }
    if (!closed || closed.pageCount <= header.index) throw new Error(`page ${header.index} was sent but the record doesn't show it`);
    this.cursor = page.next;
    this.posted += 1;
    this.last = { page: header.index, entries: [header.firstEntry, header.lastEntry], turns: [header.firstTurn, header.lastTurn], lines: header.lines, bytes: header.textLen, at: new Date(this.now()).toISOString() };
    if (this.log) {
      try {
        fs.mkdirSync(path.dirname(this.log), { recursive: true });
        fs.appendFileSync(this.log, JSON.stringify({ ...this.last, record: this.record.toBase58(), hour: header.fromTs ? new Date(Math.floor((header.fromTs * 1000) / HOUR_MS) * HOUR_MS).toISOString() : null, chainSlot: header.chainSlot, recordHead: header.recordHead.toString("hex"), textHash: textHash(text).toString("hex"), head: closed.head.toString("hex"), ms: this.now() - began, transactions: signatures }) + "\n");
      } catch (e) {
        this.say(`pages: couldn't add to ${this.log}: ${e.message}`);
      }
    }
    return header;
  }

  /** Posts every page that is due, at most `max` of them. Gives how many were posted. */
  async catchUp(max = Infinity) {
    let n = 0;
    while (n < max) {
      const header = await this.step();
      if (!header) break;
      n += 1;
      this.say(`pages: page ${header.index} is on Solana: entries ${header.firstEntry} to ${header.lastEntry}, ${header.lines} lines, ${header.textLen} bytes`);
    }
    return n;
  }

  /** Looks for a due page every `everyMs`, and never lets a failure reach the story. */
  start(everyMs = 60_000, maxPerLook = 6) {
    const look = async () => {
      if (this.busy) return;
      this.busy = true;
      try {
        await this.catchUp(maxPerLook);
        this.problem = null;
      } catch (e) {
        const problem = String(e.message || e).split("\n")[0];
        if (problem !== this.problem) this.say(`pages: ${problem}`);
        this.problem = problem;
      } finally {
        this.busy = false;
      }
    };
    this.timer = setInterval(look, everyMs);
    if (this.timer.unref) this.timer.unref();
    look();
    return this;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** For /rpc/info: where the record is, the last page this posted, and what is wrong if
   *  the last look failed. */
  info() {
    return { program: this.programId.toBase58(), record: this.record.toBase58(), id: this.id, posted: this.posted, last: this.last, problem: this.problem };
  }
}

// ---------------------------------------------------------------- command line

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 || process.argv[i + 1] === undefined ? fallback : process.argv[i + 1];
}

/** `init`: the program's upgrade authority starts a story's record and names its recorder. */
async function init() {
  const rpc = arg("rpc", null);
  const adminKey = arg("admin", null);
  const recorderAddress = arg("recorder", null);
  if (!rpc || !adminKey || !recorderAddress) throw new Error("usage: node apps/terminal/story/pages.cjs init --rpc <Solana RPC URL> --admin <the program's upgrade authority, a keypair> --recorder <address> [--id 1] [--program <address>]");
  const admin = loadKey(adminKey);
  const recorder = new PublicKey(recorderAddress);
  const programId = new PublicKey(arg("program", PROGRAM_ID.toBase58()));
  const id = Number(arg("id", 1));
  // The admin signs and pays here; it never posts a page.
  const pages = new Pages({ file: null, connection: new Connection(rpc, "confirmed"), recorder: admin, id, programId });
  const there = await pages.state();
  if (there) {
    console.log(`record ${pages.record.toBase58()} is already started: ${there.pageCount} page${there.pageCount === 1 ? "" : "s"}, recorder ${there.recorder.toBase58()}`);
    return;
  }
  const signature = await pages.send(ix.initialize(programId, admin.publicKey, id, recorder));
  console.log(`record ${pages.record.toBase58()} started on ${hostOf(rpc)} (story ${id}, recorder ${recorder.toBase58()}): ${signature}`);
}

async function main() {
  if (process.argv[2] === "init") return init();
  const file = arg("record", null);
  const rpc = arg("rpc", null);
  const key = arg("key", null);
  if (!file || !rpc || !key) throw new Error("usage: node apps/terminal/story/pages.cjs --record story.jsonl --rpc <Solana RPC URL> --key <recorder keypair> [--id 1] [--program <address>] [--log pages.jsonl] [--max-pages N]\n       node apps/terminal/story/pages.cjs init --rpc <URL> --admin <keypair> --recorder <address>");
  const recorder = loadKey(key);
  const programId = new PublicKey(arg("program", PROGRAM_ID.toBase58()));
  const id = Number(arg("id", 1));
  const connection = new Connection(rpc, "confirmed");
  const pages = new Pages({ file, connection, recorder, id, programId, log: arg("log", null), priority: Number(arg("priority", 0)) });
  console.error(`pages: record ${pages.record.toBase58()} on ${hostOf(rpc)}, recorder ${recorder.publicKey.toBase58()}`);
  const max = arg("max-pages", null);
  const n = await pages.catchUp(max === null ? Infinity : Number(max));
  const state = await pages.state();
  console.log(`${n} page${n === 1 ? "" : "s"} posted; the record holds ${state.pageCount} page${state.pageCount === 1 ? "" : "s"}, ${state.nextEntry} entries, ${state.textBytes} bytes of text`);
}

/** Ends the process with `code` once what it printed is out. The Solana library keeps its
 *  connections open for a while after the last answer, and against a node over the network
 *  that keeps a finished command from ending by itself. */
function finish(code) {
  process.stderr.write("", () => process.stdout.write("", () => process.exit(code)));
}

if (require.main === module) {
  main().then(
    () => finish(0),
    (e) => {
      console.error(e.message || e);
      finish(1);
    },
  );
}

module.exports = { finish, PROGRAM_ID, CHUNK, MAX_TEXT_LEN, HEADER_LEN, RECORD_LEN, HOUR_MS, GRACE_MS, ZERO, textLine, parseText, textHash, headerBytes, parseHeader, nextHead, readEntries, seek, buildPage, cutPage, pageOfRange, recordPda, programDataOf, parseRecord, ix, disc, decodeIx, loadKey, hostOf, Pages };
