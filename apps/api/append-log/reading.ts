import fs from "node:fs";
import { hashOf, parseEntry, splitLines, type Entry, type LogEnd } from "./entries.ts";

export type LogCheck = LogEnd & { problems: string[]; entries: number; lines: number; passes: number; first: unknown; last: unknown };

export const PART_BYTES = 1024 * 1024;

export function readPart(fd: number, from: number, length: number): Buffer {
  const part = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const more = fs.readSync(fd, part, got, length - got, from + got);
    if (!more) break;
    got += more;
  }
  return part.subarray(0, got);
}

function readLines(file: string, onLine: (line: Buffer) => void, tailBytes = Infinity): { endsMidEntry: boolean } {
  const fd = fs.openSync(file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    let at = Math.max(0, size - tailBytes);
    let inEarlierEntry = at > 0;
    let rest: Buffer = Buffer.alloc(0);
    while (at < size) {
      const part = readPart(fd, at, Math.min(PART_BYTES, size - at));
      if (!part.length) break;
      at += part.length;
      const split = splitLines(Buffer.concat([rest, part]));
      for (const line of split.lines) {
        if (!inEarlierEntry) onLine(line);
        inEarlierEntry = false;
      }
      rest = split.rest;
    }
    return { endsMidEntry: rest.length > 0 };
  } finally {
    fs.closeSync(fd);
  }
}

export function eachEntry<Read = Entry>(file: string, onEntry: (entry: Read, hash: string) => void, tailBytes?: number): void {
  const onLine = (line: Buffer): void => {
    const entry = parseEntry(line);
    if (entry) onEntry(entry as Read, hashOf(line));
  };
  readLines(file, onLine, tailBytes);
}

function countTurn(found: LogCheck, entry: Entry): void {
  if (entry.type === "pass") found.passes += 1;
  if (entry.type !== "line") return;
  found.lines += 1;
  if (found.first === null) found.first = entry.n;
  found.last = entry.n;
}

export function checkLog(file: string): LogCheck {
  const found: LogCheck = { problems: [], entries: 0, lines: 0, passes: 0, first: null, last: null, bytes: 0, head: null };
  const { endsMidEntry } = readLines(file, (line) => {
    found.entries += 1;
    const entry = parseEntry(line);
    if (!entry) found.problems.push(`entry ${found.entries} isn't JSON`);
    else if (entry.prev !== found.head) found.problems.push(`entry ${found.entries} doesn't follow the entry before it`);
    if (entry) countTurn(found, entry);
    found.head = hashOf(line);
    found.bytes += line.length + 1;
  });
  if (endsMidEntry) found.problems.push("the copy ends in the middle of an entry");
  return found;
}
