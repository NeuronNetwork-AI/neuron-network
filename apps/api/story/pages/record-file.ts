import fs from "node:fs";
import { sha256 } from "./hashes.ts";
import { isEntry } from "./text.ts";
import type { StoredEntry } from "./text.ts";

const READ_CHUNK = 1 << 20;
const NEWLINE = 10;

export type Cursor = { index: number; offset: number };
export type ReadEntry = { entry: StoredEntry | null; hash: Buffer; index: number; end: number };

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
