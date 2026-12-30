import { pages } from "../story/index.ts";
import type { ClosedPage, RecordState } from "./pages-replay.ts";

const { ZERO } = pages;
const START = { index: 0, offset: 0 };
const EVERY_HOUR_OVER = Number.MAX_SAFE_INTEGER;

type FilePages = { count: number; head: Buffer; recordHead: Buffer; textBytes: number };

const hex = (bytes: Buffer): string => bytes.toString("hex");

export function headBefore(file: string, index: number): Buffer | null {
  if (index === 0) return ZERO;
  const at = pages.seek(file, START, index - 1);
  if (!at) return null;
  let head: Buffer | null = null;
  pages.readEntries(file, at, ({ hash }) => {
    head = hash;
    return false;
  });
  return head;
}

export function againstFile(list: readonly ClosedPage[], file: string): string[] {
  const [first] = list;
  if (!first) return [];
  const problems: string[] = [];
  let cursor = START;
  let prevRecordHead = headBefore(file, first.header.firstEntry);
  if (!prevRecordHead) return [`page ${first.header.index}: the file doesn't hold the entry before ${first.header.firstEntry}`];
  for (const { header, text } of list) {
    const { index, firstEntry, lastEntry } = header;
    const page = pages.pageOfRange(file, cursor, firstEntry, lastEntry);
    if (!page) return [...problems, `page ${index}: the file doesn't hold entries ${firstEntry} to ${lastEntry}`];
    if (!pages.headerBytes({ ...page.header, index, prevRecordHead }).equals(pages.headerBytes(header))) problems.push(`page ${index}: its header isn't what the file gives for entries ${firstEntry} to ${lastEntry}`);
    if (!page.text.equals(text)) problems.push(`page ${index}: its text isn't what the file gives`);
    cursor = page.next;
    prevRecordHead = page.header.recordHead;
  }
  return problems;
}

function cutLikeTheServer(file: string, { nextEntry }: RecordState): FilePages | string {
  const cut: FilePages = { count: 0, head: ZERO, recordHead: ZERO, textBytes: 0 };
  let cursor = START;
  while (cursor.index < nextEntry) {
    const page = pages.cutPage(file, cursor, EVERY_HOUR_OVER);
    if (!page) return `the file holds ${cursor.index} entries, the account's pages cover ${nextEntry}`;
    if (page.header.lastEntry >= nextEntry) return `the file's hours don't end where the account's pages do: its page ${cut.count} runs to entry ${page.header.lastEntry}, the account's pages stop before entry ${nextEntry}`;
    const header = { ...page.header, index: cut.count, prevRecordHead: cut.recordHead };
    cut.head = pages.nextHead(cut.head, header, pages.textHash(page.text));
    cut.recordHead = header.recordHead;
    cut.textBytes += header.textLen;
    cut.count += 1;
    cursor = page.next;
  }
  return cut;
}

export function accountAgainstFile(state: RecordState, file: string): string[] {
  const cut = cutLikeTheServer(file, state);
  if (typeof cut === "string") return [cut];
  const problems: string[] = [];
  if (state.pageCount !== cut.count) problems.push(`the account says ${state.pageCount} pages, the file gives ${cut.count}`);
  if (state.textBytes !== cut.textBytes) problems.push(`the account counts ${state.textBytes} bytes of text, the file gives ${cut.textBytes}`);
  if (!state.recordHead.equals(cut.recordHead)) problems.push(`the account's file fingerprint is ${hex(state.recordHead)}, the file gives ${hex(cut.recordHead)}`);
  if (!state.head.equals(cut.head)) problems.push(`the account's fingerprint of the pages is ${hex(state.head)}, the file gives ${hex(cut.head)}`);
  return problems;
}
