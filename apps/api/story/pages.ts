import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const PROGRAM_ID = new PublicKey("B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T");
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const CHUNK = 900;
export const MAX_TEXT_LEN = 1 << 20;
const TEXT_DOMAIN = Buffer.from("neuron-record-text-v1");
const PAGE_DOMAIN = Buffer.from("neuron-record-page-v1");
const RECORD_SEED = Buffer.from("record");
export const HEADER_LEN = 136;
export const RECORD_LEN = 550;
export const HOUR_MS = 3_600_000;
export const GRACE_MS = 60_000;
const SEND_LOOK_MS = 400;
const SEND_WAIT_MS = 120_000;
const READ_CHUNK = 1 << 20;
const NEWLINE = 10;
export const ZERO = Buffer.alloc(32);

type Bytes = Buffer | Uint8Array;
type StoredEntry = Record<string, unknown>;
export type PageLine =
  | { type: "start"; chain: string | undefined; genesis: string | undefined; program: string | undefined; model: string | undefined; sha256: string | undefined; next: string | undefined }
  | { type: "chapter"; chapter: number; opening: string | undefined }
  | { type: "line"; n: number; who: string | undefined; line: string }
  | { type: "pass"; n: number; who: string | undefined }
  | { type: "other"; what: string };
export type PageBody = { firstEntry: number; lastEntry: number; recordHead: Buffer; firstTurn: number; lastTurn: number; lines: number; chainSlot: number; fromTs: number; toTs: number; textLen: number };
export type PageHeader = PageBody & { index: number; prevRecordHead: Buffer };
export type Cursor = { index: number; offset: number };
export type ReadEntry = { entry: StoredEntry | null; hash: Buffer; index: number; end: number };
export type CutPage = { header: PageBody; text: Buffer; next: Cursor };
export type StoryRecord = ReturnType<typeof parseRecord>;
export type PostedPage = { page: number; entries: [number, number]; turns: [number, number]; lines: number; bytes: number; at: string };
export type PagesInfo = { program: string; record: string; id: number; posted: number; last: PostedPage | null; problem: string | null };
export type DecodedIx =
  | { name: "open_page"; header: PageHeader }
  | { name: "write_text"; index: number; offset: number; bytes: Buffer }
  | { name: "close_page" | "abandon_page"; index: number }
  | { name: "initialize"; id: number; recorder: PublicKey }
  | { name: "set_recorder" | "propose_admin" | "accept_admin" };

const sha256 = (...parts: Bytes[]): Buffer => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest();
};
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const isEntry = (value: unknown): value is StoredEntry => typeof value === "object" && value !== null;

const field = (value: unknown): string => (value === undefined || value === null ? "" : String(value).replace(/[\t\r\n]+/g, " "));
const row = (...values: unknown[]): string => values.map(field).join("\t");

export function textLine(entry: unknown): string {
  if (!isEntry(entry)) return "X\t";
  const speaker = entry["name"] || entry["who"];
  switch (entry["type"]) {
    case "start": {
      const model = isEntry(entry["model"]) ? entry["model"] : {};
      return row("S", entry["chain"], entry["genesis"], entry["program"], model["name"], model["sha256"], entry["next"]);
    }
    case "chapter":
      return row("C", entry["chapter"], entry["opening"]);
    case "line":
      return row("L", entry["n"], speaker, entry["line"]);
    case "pass":
      return row("P", entry["n"], speaker);
    default:
      return row("X", entry["type"]);
  }
}

function parseLine(line: string): PageLine {
  const [kind, first, second, ...rest] = line.split("\t");
  switch (kind) {
    case "S": {
      const [program, model, sha, next] = rest;
      return { type: "start", chain: first, genesis: second, program, model, sha256: sha, next };
    }
    case "C":
      return { type: "chapter", chapter: Number(first), opening: second };
    case "L":
      return { type: "line", n: Number(first), who: second, line: rest.join("\t") };
    case "P":
      return { type: "pass", n: Number(first), who: second };
    default:
      return { type: "other", what: first || "" };
  }
}

export const parseText = (text: Buffer): PageLine[] => text.toString("utf8").split("\n").filter(Boolean).map(parseLine);

export function textHash(text: Bytes, upTo = text.length): Buffer {
  let hash: Buffer = ZERO;
  for (let at = 0; at < upTo; at += CHUNK) hash = sha256(TEXT_DOMAIN, hash, text.subarray(at, Math.min(at + CHUNK, text.length)));
  return hash;
}

const u32 = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(Number(value));
  return bytes;
};
const u64 = (value: number | bigint): Buffer => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(value));
  return bytes;
};
const i64 = (value: number | bigint): Buffer => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigInt64LE(BigInt(value));
  return bytes;
};

export function headerBytes(header: PageHeader): Buffer {
  const { index, firstEntry, lastEntry, prevRecordHead, recordHead, firstTurn, lastTurn, lines, chainSlot, fromTs, toTs, textLen } = header;
  const bytes = Buffer.concat([u64(index), u64(firstEntry), u64(lastEntry), prevRecordHead, recordHead, u64(firstTurn), u64(lastTurn), u32(lines), u64(chainSlot), i64(fromTs), i64(toTs), u32(textLen)]);
  if (bytes.length !== HEADER_LEN) throw new Error(`a page header is ${HEADER_LEN} bytes, got ${bytes.length}`);
  return bytes;
}

export function parseHeader(bytes: Buffer, at = 0): PageHeader {
  const number = (offset: number): number => Number(bytes.readBigUInt64LE(at + offset));
  return {
    index: number(0),
    firstEntry: number(8),
    lastEntry: number(16),
    prevRecordHead: Buffer.from(bytes.subarray(at + 24, at + 56)),
    recordHead: Buffer.from(bytes.subarray(at + 56, at + 88)),
    firstTurn: number(88),
    lastTurn: number(96),
    lines: bytes.readUInt32LE(at + 104),
    chainSlot: number(108),
    fromTs: Number(bytes.readBigInt64LE(at + 116)),
    toTs: Number(bytes.readBigInt64LE(at + 124)),
    textLen: bytes.readUInt32LE(at + 132),
  };
}

export const nextHead = (prev: Bytes, header: PageHeader, hash: Bytes): Buffer => sha256(PAGE_DOMAIN, prev, headerBytes(header), hash);

function parseEntry(line: Buffer): StoredEntry | null {
  try {
    const entry: unknown = JSON.parse(line.toString("utf8"));
    return isEntry(entry) ? entry : null;
  } catch {
    return null;
  }
}

export function readEntries(file: string, cursor: Cursor, onEntry: (read: ReadEntry) => boolean | void): void {
  const fd = fs.openSync(file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    let at = cursor.offset;
    let { index } = cursor;
    let rest: Buffer = Buffer.alloc(0);
    let restAt = at;
    while (at < size) {
      const part = Buffer.alloc(Math.min(READ_CHUNK, size - at));
      const got = fs.readSync(fd, part, 0, part.length, at);
      if (!got) break;
      at += got;
      const data = Buffer.concat([rest, part.subarray(0, got)]);
      let from = 0;
      for (let end = data.indexOf(NEWLINE); end >= 0; end = data.indexOf(NEWLINE, from)) {
        const line = data.subarray(from, end);
        from = end + 1;
        if (onEntry({ entry: parseEntry(line), hash: sha256(line), index, end: restAt + from }) === false) return;
        index += 1;
      }
      rest = Buffer.from(data.subarray(from));
      restAt += from;
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function seek(file: string, cursor: Cursor, index: number): Cursor | null {
  const start = cursor.index > index ? { index: 0, offset: 0 } : cursor;
  if (start.index === index) return start;
  const fd = fs.openSync(file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    const part = Buffer.alloc(READ_CHUNK);
    let passed = start.index;
    for (let at = start.offset; at < size;) {
      const got = fs.readSync(fd, part, 0, Math.min(READ_CHUNK, size - at), at);
      if (!got) break;
      const data = part.subarray(0, got);
      for (let end = data.indexOf(NEWLINE); end >= 0; end = data.indexOf(NEWLINE, end + 1)) {
        passed += 1;
        if (passed === index) return { index, offset: at + end + 1 };
      }
      at += got;
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

const timeOf = (entry: StoredEntry | null): number => (entry ? Date.parse(entry["at"] as string) : NaN);
const hourOf = (entry: StoredEntry | null): number | null => {
  const at = timeOf(entry);
  return Number.isFinite(at) ? Math.floor(at / HOUR_MS) : null;
};
const secondsOf = (entry: StoredEntry | null): number => {
  const at = timeOf(entry);
  return Number.isFinite(at) ? Math.floor(at / 1000) : 0;
};
const isTurn = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

function turnOf(entry: StoredEntry | null): number[] {
  if (entry?.["type"] !== "line" && entry?.["type"] !== "pass") return [];
  return isTurn(entry["n"]) ? [entry["n"]] : [];
}

function lastSlotOf(entry: StoredEntry | null): number {
  const slots = entry?.["slots"];
  const last = Array.isArray(slots) ? Number(slots.at(-1)) : 0;
  return Number.isSafeInteger(last) ? last : 0;
}

export function buildPage(items: Pick<ReadEntry, "entry" | "hash" | "index">[]): { header: PageBody; text: Buffer } {
  const [first, last] = [items[0], items.at(-1)];
  if (!first || !last) throw new Error("a page holds at least one entry");
  const text = Buffer.from(`${items.map(({ entry }) => textLine(entry)).join("\n")}\n`, "utf8");
  const turns = items.flatMap(({ entry }) => turnOf(entry));
  const seconds = items.map(({ entry }) => secondsOf(entry)).filter((at) => at > 0);
  return {
    header: {
      firstEntry: first.index,
      lastEntry: last.index,
      recordHead: last.hash,
      firstTurn: turns[0] ?? 0,
      lastTurn: turns.at(-1) ?? 0,
      lines: items.filter(({ entry }) => entry?.["type"] === "line").length,
      chainSlot: items.reduce((highest, { entry }) => Math.max(highest, lastSlotOf(entry)), 0),
      fromTs: seconds[0] ?? 0,
      toTs: seconds.at(-1) ?? 0,
      textLen: text.length,
    },
    text,
  };
}

export function cutPage(file: string, cursor: Cursor, now: number): CutPage | null {
  const items: ReadEntry[] = [];
  let hour: number | null = null;
  let bytes = 0;
  let over = false;
  readEntries(file, cursor, (read) => {
    const entryHour = hourOf(read.entry);
    const length = Buffer.byteLength(textLine(read.entry)) + 1;
    if (items.length && ((entryHour !== null && hour !== null && entryHour > hour) || bytes + length > MAX_TEXT_LEN)) {
      over = true;
      return false;
    }
    if (length > MAX_TEXT_LEN) throw new Error(`entry ${read.index} of ${file} is too long for a page`);
    hour ??= entryHour;
    items.push(read);
    bytes += length;
    return true;
  });
  const last = items.at(-1);
  const hourHasPassed = hour !== null && now >= (hour + 1) * HOUR_MS + GRACE_MS;
  if (!last || !(over || hourHasPassed)) return null;
  return { ...buildPage(items), next: { index: last.index + 1, offset: last.end } };
}

export function pageOfRange(file: string, cursor: Cursor, first: number, last: number): (CutPage & { start: Cursor }) | null {
  const start = seek(file, cursor, first);
  if (!start) return null;
  const items: ReadEntry[] = [];
  readEntries(file, start, (read) => {
    items.push(read);
    return read.index < last;
  });
  const end = items.at(-1);
  if (!end || items.length !== last - first + 1) return null;
  return { ...buildPage(items), next: { index: end.index + 1, offset: end.end }, start };
}

export const disc = (name: string): Buffer => sha256(Buffer.from(`global:${name}`)).subarray(0, 8);
const ACCOUNT_DISC = sha256(Buffer.from("account:StoryRecord")).subarray(0, 8);

export const recordPda = (id: number | bigint, programId = PROGRAM_ID): PublicKey => PublicKey.findProgramAddressSync([RECORD_SEED, u64(id)], programId)[0];
export const programDataOf = (programId = PROGRAM_ID): PublicKey => PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER)[0];

export function parseRecord(data: Buffer) {
  if (data.length < RECORD_LEN) throw new Error(`the record's account is ${data.length} bytes, expected ${RECORD_LEN}`);
  if (!data.subarray(0, 8).equals(ACCOUNT_DISC)) throw new Error("that account is not a story's record");
  const number = (offset: number): number => Number(data.readBigUInt64LE(offset));
  return {
    admin: new PublicKey(data.subarray(8, 40)),
    recorder: new PublicKey(data.subarray(40, 72)),
    id: number(72),
    pageCount: number(80),
    nextEntry: number(88),
    recordHead: Buffer.from(data.subarray(96, 128)),
    head: Buffer.from(data.subarray(128, 160)),
    textBytes: number(160),
    lastPostedAt: Number(data.readBigInt64LE(168)),
    last: parseHeader(data, 176),
    lastTextHash: Buffer.from(data.subarray(312, 344)),
    open: data[344] !== 0,
    page: parseHeader(data, 345),
    written: data.readUInt32LE(481),
    textHash: Buffer.from(data.subarray(485, 517)),
  };
}

const recorderIx = (programId: PublicKey, record: PublicKey, recorder: PublicKey, name: string, ...parts: Bytes[]): TransactionInstruction =>
  new TransactionInstruction({
    programId,
    keys: [
      { pubkey: recorder, isSigner: true, isWritable: false },
      { pubkey: record, isSigner: false, isWritable: true },
    ],
    data: Buffer.concat([disc(name), ...parts]),
  });

export const ix = {
  initialize: (programId: PublicKey, admin: PublicKey, id: number, recorder: PublicKey): TransactionInstruction =>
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
  openPage: (programId: PublicKey, record: PublicKey, recorder: PublicKey, header: PageHeader) => recorderIx(programId, record, recorder, "open_page", headerBytes(header)),
  writeText: (programId: PublicKey, record: PublicKey, recorder: PublicKey, index: number, offset: number, bytes: Bytes) => recorderIx(programId, record, recorder, "write_text", u64(index), u32(offset), u32(bytes.length), bytes),
  closePage: (programId: PublicKey, record: PublicKey, recorder: PublicKey, index: number) => recorderIx(programId, record, recorder, "close_page", u64(index)),
  abandonPage: (programId: PublicKey, record: PublicKey, recorder: PublicKey, index: number) => recorderIx(programId, record, recorder, "abandon_page", u64(index)),
};

const NAMES = ["initialize", "open_page", "write_text", "close_page", "abandon_page", "set_recorder", "propose_admin", "accept_admin"] as const;
const BY_DISC = new Map(NAMES.map((name) => [disc(name).toString("hex"), name] as const));

export function decodeIx(data: Bytes): DecodedIx | null {
  const name = BY_DISC.get(Buffer.from(data.subarray(0, 8)).toString("hex"));
  const body = Buffer.from(data.subarray(8));
  switch (name) {
    case undefined:
      return null;
    case "open_page":
      return body.length >= HEADER_LEN ? { name, header: parseHeader(body) } : null;
    case "write_text": {
      if (body.length < 16) return null;
      const length = body.readUInt32LE(12);
      return body.length >= 16 + length ? { name, index: Number(body.readBigUInt64LE(0)), offset: body.readUInt32LE(8), bytes: Buffer.from(body.subarray(16, 16 + length)) } : null;
    }
    case "close_page":
    case "abandon_page":
      return body.length >= 8 ? { name, index: Number(body.readBigUInt64LE(0)) } : null;
    case "initialize":
      return body.length >= 40 ? { name, id: Number(body.readBigUInt64LE(0)), recorder: new PublicKey(body.subarray(8, 40)) } : null;
    default:
      return { name };
  }
}

export function loadKey(value: string): Keypair {
  const text = value.trim().startsWith("[") ? value : fs.readFileSync(value, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(text)));
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(an address that isn't a URL)";
  }
}

export type SolanaConnection = Pick<Connection, "getAccountInfo" | "getLatestBlockhash" | "sendRawTransaction" | "getSignatureStatuses" | "getBlockHeight">;
export type PagesParts = {
  file: string;
  connection: SolanaConnection;
  recorder: Keypair;
  id?: number;
  programId?: PublicKey;
  log?: string | null;
  now?: () => number;
  priority?: number;
  say?: (line: string) => void;
  pause?: (ms: number) => Promise<void>;
};
type DuePage = CutPage & { header: PageHeader };
type RecordAt = Pick<StoryRecord, "open" | "page" | "pageCount" | "written">;

const PRIORITY_UNITS = 60_000;
const RETRIES_MAX = 5;
const RETRY_WAIT_MS = 500;
const SHOWN_TRIES = 10;
const SHOWN_WAIT_MS = 1_000;
const HEIGHT_EVERY = 5;

export class Pages {
  readonly file: string;
  readonly connection: SolanaConnection;
  readonly recorder: Keypair;
  readonly id: number;
  readonly programId: PublicKey;
  readonly record: PublicKey;
  readonly log: string | null;
  readonly now: () => number;
  readonly priority: number;
  readonly say: (line: string) => void;
  readonly pause: (ms: number) => Promise<void>;
  cursor: Cursor = { index: 0, offset: 0 };
  posted = 0;
  last: PostedPage | null = null;
  problem: string | null = null;
  busy = false;
  timer: NodeJS.Timeout | null = null;

  constructor({ file, connection, recorder, id = 1, programId = PROGRAM_ID, log = null, now = Date.now, priority = 0, say = (line) => console.error(line), pause = sleep }: PagesParts) {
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
    this.pause = pause;
  }

  async state(): Promise<StoryRecord | null> {
    const account = await this.connection.getAccountInfo(this.record, "confirmed");
    return account ? parseRecord(account.data) : null;
  }

  async send(instruction: TransactionInstruction): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: this.recorder.publicKey, blockhash, lastValidBlockHeight });
    if (this.priority) tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: PRIORITY_UNITS }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: this.priority }));
    tx.add(instruction);
    tx.sign(this.recorder);
    const signature = await this.connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 5 });
    await this.#confirmed(signature, lastValidBlockHeight);
    return signature;
  }

  async step(): Promise<PageHeader | null> {
    const state = await this.state();
    if (!state) throw new Error(`no record ${this.record.toBase58()} on Solana yet (it has to be started first)`);
    if (!state.recorder.equals(this.recorder.publicKey)) throw new Error(`the record's recorder is ${state.recorder.toBase58()}, this key is ${this.recorder.publicKey.toBase58()}`);
    if (!fs.existsSync(this.file)) return null;
    const page = state.open ? this.#leftOpen(state) : this.#nextDue(state);
    if (!page && !state.open) return null;
    if (!page) {
      this.say(`pages: page ${state.page.index} was left open and no longer matches the file; starting it again`);
      await this.send(ix.abandonPage(this.programId, this.record, this.recorder.publicKey, state.page.index));
      return this.step();
    }
    const began = this.now();
    const transactions = await this.#sendPage(page, state);
    const closed = await this.#shownClosed(page.header.index);
    this.#note(page, closed.head, { began, transactions });
    return page.header;
  }

  async catchUp(max = Infinity): Promise<number> {
    let posted = 0;
    while (posted < max) {
      const header = await this.step();
      if (!header) break;
      posted += 1;
      this.say(`pages: page ${header.index} is on Solana: entries ${header.firstEntry} to ${header.lastEntry}, ${header.lines} lines, ${header.textLen} bytes`);
    }
    return posted;
  }

  start(everyMs = 60_000, maxPerLook = 6): this {
    const look = async (): Promise<void> => {
      if (this.busy) return;
      this.busy = true;
      try {
        await this.catchUp(maxPerLook);
        this.problem = null;
      } catch (error) {
        const problem = String((error as Error).message || error).split("\n")[0] ?? "";
        if (problem !== this.problem) this.say(`pages: ${problem}`);
        this.problem = problem;
      } finally {
        this.busy = false;
      }
    };
    this.timer = setInterval(look, everyMs);
    this.timer.unref();
    look();
    return this;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  info(): PagesInfo {
    return { program: this.programId.toBase58(), record: this.record.toBase58(), id: this.id, posted: this.posted, last: this.last, problem: this.problem };
  }

  async #confirmed(signature: string, lastValidBlockHeight: number): Promise<void> {
    const began = Date.now();
    for (let look = 1; ; look++) {
      const status = (await this.connection.getSignatureStatuses([signature])).value[0];
      if (status?.err) throw new Error(`transaction ${signature} failed: ${JSON.stringify(status.err)}`);
      if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return;
      if (Date.now() - began > SEND_WAIT_MS) throw new Error(`transaction ${signature} wasn't confirmed in ${SEND_WAIT_MS / 1000} seconds`);
      if (look % HEIGHT_EVERY === 0 && (await this.connection.getBlockHeight("confirmed")) > lastValidBlockHeight) throw new Error(`transaction ${signature} ran out of time before it was confirmed`);
      await this.pause(SEND_LOOK_MS);
    }
  }

  #leftOpen({ page: open, written, textHash: arrived }: StoryRecord): DuePage | null {
    const page = pageOfRange(this.file, this.cursor, open.firstEntry, open.lastEntry);
    if (!page) return null;
    const header = { ...page.header, index: open.index, prevRecordHead: open.prevRecordHead };
    const same = headerBytes(header).equals(headerBytes(open)) && textHash(page.text, written).equals(arrived);
    return same ? { ...page, header } : null;
  }

  #nextDue({ nextEntry, pageCount, recordHead }: StoryRecord): DuePage | null {
    const start = seek(this.file, this.cursor, nextEntry);
    if (!start) throw new Error(`${this.file} holds fewer than the ${nextEntry} entries Solana already has`);
    this.cursor = start;
    const page = cutPage(this.file, start, this.now());
    if (!page) return null;
    const prev = this.#prevNamedAt(start);
    if (!prev.equals(recordHead)) throw new Error(`entry ${nextEntry} of ${this.file} doesn't follow what Solana has (it names ${prev.toString("hex")}, the last page ended on ${recordHead.toString("hex")})`);
    return { ...page, header: { ...page.header, index: pageCount, prevRecordHead: recordHead } };
  }

  #prevNamedAt(cursor: Cursor): Buffer {
    let prev: unknown = null;
    readEntries(this.file, cursor, ({ entry }) => {
      prev = entry?.["prev"];
      return false;
    });
    return typeof prev === "string" ? Buffer.from(prev, "hex") : ZERO;
  }

  async #sendPage({ header, text }: DuePage, found: RecordAt): Promise<string[]> {
    const signatures: string[] = [];
    let at = found;
    let failures = 0;
    while (at.open || at.pageCount <= header.index) {
      try {
        const { signature, then } = await this.#sendNext(header, text, at);
        signatures.push(signature);
        if (!then) break;
        at = then;
        failures = 0;
      } catch (error) {
        failures += 1;
        if (failures > RETRIES_MAX) throw error;
        await this.pause(RETRY_WAIT_MS * failures);
        const seen = await this.state();
        if (!seen) throw error;
        if (seen.open && !headerBytes(seen.page).equals(headerBytes(header))) throw new Error(`another page is open on the record (page ${seen.page.index}); leaving it alone`);
        at = seen;
      }
    }
    return signatures;
  }

  async #sendNext(header: PageHeader, text: Buffer, at: RecordAt): Promise<{ signature: string; then: RecordAt | null }> {
    const recorder = this.recorder.publicKey;
    if (!at.open) {
      const signature = await this.send(ix.openPage(this.programId, this.record, recorder, header));
      return { signature, then: { ...at, open: true, page: header, written: 0 } };
    }
    if (at.written < header.textLen) {
      const piece = text.subarray(at.written, Math.min(at.written + CHUNK, header.textLen));
      const signature = await this.send(ix.writeText(this.programId, this.record, recorder, header.index, at.written, piece));
      return { signature, then: { ...at, written: at.written + piece.length } };
    }
    return { signature: await this.send(ix.closePage(this.programId, this.record, recorder, header.index)), then: null };
  }

  async #shownClosed(index: number): Promise<StoryRecord> {
    for (let tries = 0; ; tries++) {
      const seen = await this.state();
      if (seen && seen.pageCount > index) return seen;
      if (tries === SHOWN_TRIES) throw new Error(`page ${index} was sent but the record doesn't show it`);
      await this.pause(SHOWN_WAIT_MS);
    }
  }

  #note({ header, text, next }: DuePage, head: Buffer, { began, transactions }: { began: number; transactions: string[] }): void {
    this.cursor = next;
    this.posted += 1;
    this.last = { page: header.index, entries: [header.firstEntry, header.lastEntry], turns: [header.firstTurn, header.lastTurn], lines: header.lines, bytes: header.textLen, at: new Date(this.now()).toISOString() };
    if (!this.log) return;
    const hour = header.fromTs ? new Date(Math.floor((header.fromTs * 1000) / HOUR_MS) * HOUR_MS).toISOString() : null;
    const entry = { ...this.last, record: this.record.toBase58(), hour, chainSlot: header.chainSlot, recordHead: header.recordHead.toString("hex"), textHash: textHash(text).toString("hex"), head: head.toString("hex"), ms: this.now() - began, transactions };
    try {
      fs.mkdirSync(path.dirname(this.log), { recursive: true });
      fs.appendFileSync(this.log, `${JSON.stringify(entry)}\n`);
    } catch (error) {
      this.say(`pages: couldn't add to ${this.log}: ${(error as Error).message}`);
    }
  }
}
