import { createHash } from "node:crypto";

export type Entry = Record<string, unknown>;
export type LogEnd = { bytes: number; head: string | null };

const NEWLINE = 10;

export const hashOf = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex");

export function parseEntry(line: Buffer): Entry | null {
  try {
    const value: unknown = JSON.parse(line.toString("utf8"));
    return typeof value === "object" ? (value as Entry | null) : null;
  } catch {
    return null;
  }
}

export function splitLines(bytes: Buffer): { lines: Buffer[]; rest: Buffer } {
  const lines: Buffer[] = [];
  let from = 0;
  for (let end = bytes.indexOf(NEWLINE); end >= 0; end = bytes.indexOf(NEWLINE, from)) {
    lines.push(bytes.subarray(from, end));
    from = end + 1;
  }
  return { lines, rest: bytes.subarray(from) };
}

export function lastLine(bytes: Buffer): { line: Buffer | null; end: number; startSeen: boolean } {
  const end = bytes.lastIndexOf(NEWLINE) + 1;
  const before = end > 1 ? bytes.lastIndexOf(NEWLINE, end - 2) : -1;
  return { line: end > 0 ? bytes.subarray(before + 1, end - 1) : null, end, startSeen: before >= 0 };
}
