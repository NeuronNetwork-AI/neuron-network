import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { MAX_TEXT_LEN } from "../../pages/cutting.ts";
import { CHUNK, nextHead, textHash, ZERO } from "../../pages/hashes.ts";
import { headerBytes } from "../../pages/header.ts";
import type { PageHeader } from "../../pages/header.ts";
import { decodeIx, PROGRAM_ID, RECORD_LEN, recordPda } from "../../pages/program.ts";
import type { DecodedIx } from "../../pages/program.ts";
import type { SolanaConnection } from "../../pages/posting.ts";

const NO_PAGE: PageHeader = { index: 0, firstEntry: 0, lastEntry: 0, prevRecordHead: ZERO, recordHead: ZERO, firstTurn: 0, lastTurn: 0, lines: 0, chainSlot: 0, fromTs: 0, toTs: 0, textLen: 0 };

type Kept = { pageCount: number; nextEntry: number; recordHead: Buffer; head: Buffer; textBytes: number; open: boolean; page: PageHeader | null; written: number; textHash: Buffer; last: PageHeader | null; lastTextHash: Buffer };
type Step = { signature: string; blockTime: number; instruction: DecodedIx };
type Failure = "dropped" | "lost" | null | undefined;
type Named<Name> = Extract<DecodedIx, { name: Name }>;

const sha256 = (text: string): Buffer => crypto.createHash("sha256").update(text).digest();
function refuse(why: string): never {
  throw new Error(`custom program error: ${why}`);
}

export class FakeSolana {
  readonly recorder: Keypair;
  readonly record: PublicKey;
  state: Kept = { pageCount: 0, nextEntry: 0, recordHead: ZERO, head: ZERO, textBytes: 0, open: false, page: null, written: 0, textHash: ZERO, last: null, lastTextHash: ZERO };
  sent: string[] = [];
  steps: Step[];
  fail: Failure[] = [];
  unseen = false;
  asked = 0;
  pages: { header: PageHeader; text: Buffer }[] = [];
  text: Buffer = Buffer.alloc(0);
  n = 0;
  raw: string[] = [];
  blockhashes = 0;

  constructor(recorder: Keypair, id = 1) {
    this.recorder = recorder;
    this.record = recordPda(id);
    this.steps = [{ signature: "sig0", blockTime: 0, instruction: { name: "initialize", id, recorder: recorder.publicKey } }];
  }

  account(): Buffer {
    const { state } = this;
    const data = Buffer.alloc(RECORD_LEN);
    sha256("account:StoryRecord").copy(data, 0, 0, 8);
    this.recorder.publicKey.toBuffer().copy(data, 8);
    this.recorder.publicKey.toBuffer().copy(data, 40);
    data.writeBigUInt64LE(1n, 72);
    data.writeBigUInt64LE(BigInt(state.pageCount), 80);
    data.writeBigUInt64LE(BigInt(state.nextEntry), 88);
    state.recordHead.copy(data, 96);
    state.head.copy(data, 128);
    data.writeBigUInt64LE(BigInt(state.textBytes), 160);
    headerBytes(state.last ?? NO_PAGE).copy(data, 176);
    state.lastTextHash.copy(data, 312);
    data[344] = state.open ? 1 : 0;
    headerBytes(state.page ?? NO_PAGE).copy(data, 345);
    data.writeUInt32LE(state.written, 481);
    state.textHash.copy(data, 485);
    return data;
  }

  apply(instruction: DecodedIx): void {
    if (instruction.name === "open_page") this.#open(instruction.header);
    else if (instruction.name === "write_text") this.#write(instruction);
    else if (instruction.name === "close_page") this.#close(instruction.index);
    else if (instruction.name === "abandon_page") this.#abandon(instruction.index);
    else refuse(`unexpected ${instruction.name}`);
  }

  #open(header: PageHeader): void {
    const { state } = this;
    if (state.open) refuse("PageOpen");
    if (header.index !== state.pageCount) refuse("WrongPage");
    if (header.firstEntry !== state.nextEntry) refuse("WrongEntry");
    if (header.lastEntry < header.firstEntry) refuse("EmptyPage");
    if (!header.prevRecordHead.equals(state.recordHead)) refuse("WrongRecordHead");
    if (!(header.textLen > 0 && header.textLen <= MAX_TEXT_LEN)) refuse("BadTextLength");
    Object.assign(state, { open: true, page: header, written: 0, textHash: ZERO });
    this.text = Buffer.alloc(0);
  }

  #openPage(index: number): PageHeader {
    const { open, page } = this.state;
    if (!open || !page) return refuse("NoOpenPage");
    return index === page.index ? page : refuse("WrongPage");
  }

  #write({ index, offset, bytes }: Named<"write_text">): void {
    const { state } = this;
    const { textLen } = this.#openPage(index);
    if (offset !== state.written) refuse("WrongOffset");
    if (bytes.length !== Math.min(CHUNK, textLen - state.written)) refuse("WrongChunk");
    this.text = Buffer.concat([this.text, bytes]);
    state.written += bytes.length;
    state.textHash = textHash(this.text);
  }

  #close(index: number): void {
    const { state } = this;
    const page = this.#openPage(index);
    if (state.written !== page.textLen) refuse("TextIncomplete");
    this.pages.push({ header: page, text: this.text });
    Object.assign(state, { head: nextHead(state.head, page, state.textHash), pageCount: state.pageCount + 1, nextEntry: page.lastEntry + 1, recordHead: page.recordHead, textBytes: state.textBytes + page.textLen, last: page, lastTextHash: state.textHash, open: false, page: null, written: 0, textHash: ZERO });
  }

  #abandon(index: number): void {
    this.#openPage(index);
    Object.assign(this.state, { open: false, page: null, written: 0, textHash: ZERO });
  }

  async getAccountInfo(): Promise<{ data: Buffer }> {
    return { data: this.account() };
  }

  async getLatestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
    return { blockhash: new PublicKey(sha256(`blockhash ${this.blockhashes++}`)).toBase58(), lastValidBlockHeight: 1_000 };
  }

  async sendRawTransaction(raw: Buffer): Promise<string> {
    assert.ok(raw.length <= 1232, `a transaction is ${raw.length} bytes`);
    const transaction = Transaction.from(raw);
    assert.ok(transaction.verifySignatures(), "signed by the recorder");
    const ours = transaction.instructions.filter(({ programId }) => programId.equals(PROGRAM_ID));
    assert.strictEqual(ours.length, 1);
    const [recorder, record] = ours[0]?.keys ?? [];
    assert.ok(recorder?.pubkey.equals(this.recorder.publicKey) && recorder.isSigner);
    assert.ok(record?.pubkey.equals(this.record) && record.isWritable);
    const instruction = decodeIx(ours[0]?.data ?? Buffer.alloc(0));
    assert.ok(instruction);
    const failure = this.fail.shift();
    if (failure === "dropped") throw new Error("the transaction was dropped");
    this.apply(instruction);
    this.raw.push(raw.toString("base64"));
    this.sent.push(instruction.name);
    this.steps.push({ signature: `sig${++this.n}`, blockTime: 0, instruction });
    if (failure === "lost") throw new Error("the answer was lost");
    return `sig${this.n}`;
  }

  async getSignatureStatuses(signatures: string[]): Promise<{ value: ({ confirmationStatus: string; err: object | null } | null)[] }> {
    this.asked += 1;
    return { value: signatures.map(() => (this.unseen ? null : { confirmationStatus: "confirmed", err: null })) };
  }

  async getBlockHeight(): Promise<number> {
    return this.unseen ? 1_001 : 500;
  }
}

export const connectionTo = (solana: FakeSolana) => solana as unknown as SolanaConnection;
