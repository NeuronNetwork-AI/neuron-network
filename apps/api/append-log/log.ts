import fs from "node:fs";
import path from "node:path";
import { hashOf, lastLine, type LogEnd } from "./entries.ts";
import { PART_BYTES, readPart } from "./reading.ts";

function findEnd(fd: number, size: number): LogEnd {
  const from = Math.max(0, size - PART_BYTES);
  const tail = lastLine(readPart(fd, from, size - from));
  const { line, end } = from === 0 || tail.startSeen ? { line: tail.line, end: from + tail.end } : lastLine(readPart(fd, 0, size));
  return { bytes: end, head: line && hashOf(line) };
}

function dropUnfinishedEntry(file: string): LogEnd {
  const fd = fs.openSync(file, "r+");
  try {
    const { size } = fs.fstatSync(fd);
    const end = findEnd(fd, size);
    if (end.bytes < size) fs.ftruncateSync(fd, end.bytes);
    return end;
  } finally {
    fs.closeSync(fd);
  }
}

export class AppendLog {
  readonly file: string;
  readonly #now: () => number;
  #end: LogEnd;

  constructor(file: string, now: () => number = Date.now) {
    this.file = file;
    this.#now = now;
    this.#end = fs.existsSync(file) ? dropUnfinishedEntry(file) : { bytes: 0, head: null };
  }

  get bytes(): number {
    return this.#end.bytes;
  }

  get head(): string | null {
    return this.#end.head;
  }

  add(entry: object): boolean {
    const line = JSON.stringify({ at: new Date(this.#now()).toISOString(), ...entry, prev: this.head });
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, `${line}\n`);
    } catch (error) {
      this.#takeBackPart();
      console.error(`couldn't add to ${this.file}: ${(error as Error).message}`);
      return false;
    }
    this.#end = { bytes: this.bytes + Buffer.byteLength(line) + 1, head: hashOf(line) };
    return true;
  }

  info(): LogEnd {
    return { ...this.#end };
  }

  #takeBackPart(): void {
    try {
      if (fs.existsSync(this.file)) fs.truncateSync(this.file, this.bytes);
    } catch {}
  }
}
