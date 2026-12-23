import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

type Entry = Record<string, unknown>;
type Info = { bytes: number; head: string | null };
type Checked = Info & { problems: string[]; entries: number; lines: number; passes: number; first: unknown; last: unknown };

const CHUNK = 1 << 20;
const sha256 = (bytes: string | Buffer): string => crypto.createHash("sha256").update(bytes).digest("hex");

function read(fd: number, from: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  for (let got = 0; got < length; ) {
    const n = fs.readSync(fd, buf, got, length - got, from + got);
    if (!n) return buf.subarray(0, got);
    got += n;
  }
  return buf;
}

function lastEntry(buf: Buffer): { start: number; end: number; whole: boolean } {
  const end = buf.lastIndexOf(10) + 1;
  const before = end > 1 ? buf.lastIndexOf(10, end - 2) : -1;
  return { start: before + 1, end, whole: before >= 0 };
}

export class Transcript {
  file: string;
  now: () => number;
  bytes: number;
  head: string | null;

  constructor(file: string, now: () => number = Date.now) {
    this.file = file;
    this.now = now;
    this.bytes = 0;
    this.head = null;
    if (!fs.existsSync(file)) return;
    const fd = fs.openSync(file, "r+");
    try {
      const size = fs.fstatSync(fd).size;
      let from = Math.max(0, size - CHUNK);
      let buf = read(fd, from, size - from);
      let last = lastEntry(buf);
      if (from > 0 && !last.whole) {
        from = 0;
        buf = read(fd, 0, size);
        last = lastEntry(buf);
      }
      if (from + last.end < size) fs.ftruncateSync(fd, from + last.end);
      this.bytes = from + last.end;
      if (last.end > 0) this.head = sha256(buf.subarray(last.start, last.end - 1));
    } finally {
      fs.closeSync(fd);
    }
  }

  add(entry: object): boolean {
    const line = JSON.stringify({ at: new Date(this.now()).toISOString(), ...entry, prev: this.head });
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, line + "\n");
    } catch (e) {
      try {
        if (fs.existsSync(this.file)) fs.truncateSync(this.file, this.bytes);
      } catch {}
      console.error(`couldn't add to ${this.file}: ${(e as Error).message}`);
      return false;
    }
    this.head = sha256(line);
    this.bytes += Buffer.byteLength(line) + 1;
    return true;
  }

  info(): Info {
    return { bytes: this.bytes, head: this.head };
  }
}

export function check(file: string): Checked {
  const out: Checked = { problems: [], entries: 0, lines: 0, passes: 0, first: null, last: null, bytes: 0, head: null };
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    let rest = Buffer.alloc(0);
    for (let at = 0; at < size; ) {
      const buf = read(fd, at, Math.min(CHUNK, size - at));
      if (!buf.length) break;
      at += buf.length;
      const data = rest.length ? Buffer.concat([rest, buf]) : buf;
      let from = 0;
      for (let nl; (nl = data.indexOf(10, from)) >= 0; from = nl + 1) {
        const raw = data.subarray(from, nl);
        out.entries += 1;
        let e: Entry | null = null;
        try {
          e = JSON.parse(raw.toString("utf8"));
        } catch {}
        if (!e || typeof e !== "object") out.problems.push(`entry ${out.entries} isn't JSON`);
        else {
          if (e.prev !== out.head) out.problems.push(`entry ${out.entries} doesn't follow the entry before it`);
          if (e.type === "line") {
            out.lines += 1;
            if (out.first === null) out.first = e.n;
            out.last = e.n;
          } else if (e.type === "pass") out.passes += 1;
        }
        out.head = sha256(raw);
        out.bytes += raw.length + 1;
      }
      rest = Buffer.from(data.subarray(from));
    }
    if (rest.length) out.problems.push("the copy ends in the middle of an entry");
  } finally {
    fs.closeSync(fd);
  }
  return out;
}

export function each(file: string, fn: (entry: Entry, hash: string) => void, tail = Infinity): void {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    let at = Math.max(0, size - tail);
    let skip = at > 0;
    let rest = Buffer.alloc(0);
    while (at < size) {
      const buf = read(fd, at, Math.min(CHUNK, size - at));
      if (!buf.length) break;
      at += buf.length;
      const data = rest.length ? Buffer.concat([rest, buf]) : buf;
      let from = 0;
      for (let nl; (nl = data.indexOf(10, from)) >= 0; from = nl + 1) {
        if (skip) {
          skip = false;
          continue;
        }
        const raw = data.subarray(from, nl);
        let e: Entry | null = null;
        try {
          e = JSON.parse(raw.toString("utf8"));
        } catch {}
        if (e && typeof e === "object") fn(e, sha256(raw));
      }
      rest = Buffer.from(data.subarray(from));
    }
  } finally {
    fs.closeSync(fd);
  }
}
