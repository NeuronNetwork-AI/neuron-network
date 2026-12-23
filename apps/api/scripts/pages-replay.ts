import { pages } from "../story/index.ts";
import type { Instruction } from "./pages-history.ts";

const { ZERO } = pages;

export type PageHeader = Extract<Instruction, { name: "open_page" }>["header"];
export type RecordState = ReturnType<typeof pages.parseRecord>;
export type Step = { signature: string; blockTime: number | null; instruction: Instruction };
type Place = { pageCount: number; nextEntry: number; recordHead: Buffer };
type OpenPage = { header: PageHeader; pieces: Buffer[]; written: number; transactions: string[] };
export type ClosedPage = { header: PageHeader; text: Buffer; textHash: Buffer; head: Buffer | null; postedAt: number | null; transactions: string[] };

const hex = (bytes: Buffer): string => bytes.toString("hex");

export class Replay {
  readonly pages: ClosedPage[] = [];
  readonly problems: string[] = [];
  abandoned = 0;
  pageCount = 0;
  nextEntry = 0;
  recordHead: Buffer = ZERO;
  head: Buffer | null = ZERO;
  textBytes = 0;
  open: OpenPage | null = null;

  constructor(from: Place | null) {
    if (!from) return;
    this.pageCount = from.pageCount;
    this.nextEntry = from.nextEntry;
    this.recordHead = from.recordHead;
    this.head = null;
  }

  take({ signature, blockTime, instruction }: Step): void {
    const odd = (why: string): void => void this.problems.push(`${signature}: ${why}`);
    if (instruction.name === "open_page") this.#open(instruction.header, signature, odd);
    else if (instruction.name === "write_text") this.#write(instruction, signature, odd);
    else if (instruction.name === "close_page") this.#close(instruction.index, { signature, blockTime }, odd);
    else if (instruction.name === "abandon_page") this.#abandon(instruction.index, odd);
  }

  #open(header: PageHeader, signature: string, odd: (why: string) => void): void {
    if (this.open) odd("a page was opened while another was open");
    if (header.index !== this.pageCount) odd(`page ${header.index} was opened when page ${this.pageCount} was next`);
    if (header.firstEntry !== this.nextEntry) odd(`page ${header.index} starts at entry ${header.firstEntry}, not ${this.nextEntry}`);
    if (!header.prevRecordHead.equals(this.recordHead)) odd(`page ${header.index} doesn't start from the fingerprint the page before ended on`);
    this.open = { header, pieces: [], written: 0, transactions: [signature] };
  }

  #write({ index, offset, bytes }: Extract<Instruction, { name: "write_text" }>, signature: string, odd: (why: string) => void): void {
    const { open } = this;
    if (open?.header.index !== index) return odd("text for a page that isn't open");
    if (offset !== open.written) return odd(`a piece at ${offset} when ${open.written} bytes had arrived`);
    open.pieces.push(bytes);
    open.written += bytes.length;
    open.transactions.push(signature);
  }

  #close(index: number, { signature, blockTime }: Pick<Step, "signature" | "blockTime">, odd: (why: string) => void): void {
    const { open } = this;
    if (open?.header.index !== index) return odd("a page was closed that isn't open");
    const { header } = open;
    const text = Buffer.concat(open.pieces);
    if (text.length !== header.textLen) odd(`page ${header.index} was closed with ${text.length} of its ${header.textLen} bytes`);
    const textHash = pages.textHash(text);
    if (this.head) this.head = pages.nextHead(this.head, header, textHash);
    this.pages.push({ header, text, textHash, head: this.head, postedAt: blockTime, transactions: [...open.transactions, signature] });
    this.pageCount += 1;
    this.nextEntry = header.lastEntry + 1;
    this.recordHead = header.recordHead;
    this.textBytes += text.length;
    this.open = null;
  }

  #abandon(index: number, odd: (why: string) => void): void {
    if (this.open?.header.index !== index) odd("a page was abandoned that isn't open");
    this.open = null;
    this.abandoned += 1;
  }
}

export function replay(steps: readonly Step[], from: Place | null = null): Replay {
  const told = new Replay(from);
  for (const step of steps) told.take(step);
  return told;
}

export function against(replayed: Replay, state: RecordState): string[] {
  const problems: string[] = [];
  if (state.pageCount !== replayed.pageCount) problems.push(`the account says ${state.pageCount} pages, the transactions give ${replayed.pageCount}`);
  if (state.nextEntry !== replayed.nextEntry) problems.push(`the account's next entry is ${state.nextEntry}, the transactions give ${replayed.nextEntry}`);
  if (!state.recordHead.equals(replayed.recordHead)) problems.push(`the account's file fingerprint is ${hex(state.recordHead)}, the last page's is ${hex(replayed.recordHead)}`);
  if (!replayed.head) return problems;
  if (state.textBytes !== replayed.textBytes) problems.push(`the account counts ${state.textBytes} bytes of text, the transactions carry ${replayed.textBytes}`);
  if (!state.head.equals(replayed.head)) problems.push(`the account's fingerprint of the pages is ${hex(state.head)}, the transactions give ${hex(replayed.head)}`);
  return problems;
}
