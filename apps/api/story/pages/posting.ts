import { ComputeBudgetProgram, Transaction } from "@solana/web3.js";
import type { Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import fs from "node:fs";
import path from "node:path";
import { HOUR_MS, cutPage, pageOfRange } from "./cutting.ts";
import type { CutPage } from "./cutting.ts";
import { CHUNK, ZERO, textHash } from "./hashes.ts";
import { headerBytes } from "./header.ts";
import type { PageHeader } from "./header.ts";
import { PROGRAM_ID, ix, parseRecord, recordPda } from "./program.ts";
import type { StoryRecord } from "./program.ts";
import { readEntries, seek } from "./record-file.ts";
import type { Cursor } from "./record-file.ts";

const SEND_LOOK_MS = 400;
const SEND_WAIT_MS = 120_000;
const PRIORITY_UNITS = 60_000;
const RETRIES_MAX = 5;
const RETRY_WAIT_MS = 500;
const SHOWN_TRIES = 10;
const SHOWN_WAIT_MS = 1_000;
const HEIGHT_EVERY = 5;

export type PostedPage = { page: number; entries: [number, number]; turns: [number, number]; lines: number; bytes: number; at: string };
export type PagesInfo = { program: string; record: string; id: number; posted: number; last: PostedPage | null; problem: string | null };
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

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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
  #cursor: Cursor = { index: 0, offset: 0 };
  posted = 0;
  last: PostedPage | null = null;
  problem: string | null = null;
  #busy = false;
  #timer: NodeJS.Timeout | null = null;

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
      if (this.#busy) return;
      this.#busy = true;
      try {
        await this.catchUp(maxPerLook);
        this.problem = null;
      } catch (error) {
        const problem = String((error as Error).message || error).split("\n")[0] ?? "";
        if (problem !== this.problem) this.say(`pages: ${problem}`);
        this.problem = problem;
      } finally {
        this.#busy = false;
      }
    };
    this.#timer = setInterval(look, everyMs);
    this.#timer.unref();
    look();
    return this;
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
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
    const page = pageOfRange(this.file, this.#cursor, open.firstEntry, open.lastEntry);
    if (!page) return null;
    const header = { ...page.header, index: open.index, prevRecordHead: open.prevRecordHead };
    const same = headerBytes(header).equals(headerBytes(open)) && textHash(page.text, written).equals(arrived);
    return same ? { ...page, header } : null;
  }

  #nextDue({ nextEntry, pageCount, recordHead }: StoryRecord): DuePage | null {
    const start = seek(this.file, this.#cursor, nextEntry);
    if (!start) throw new Error(`${this.file} holds fewer than the ${nextEntry} entries Solana already has`);
    this.#cursor = start;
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
    this.#cursor = next;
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
