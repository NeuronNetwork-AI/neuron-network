import type { PageBody } from "./header.ts";
import { readEntries, seek } from "./record-file.ts";
import type { Cursor, ReadEntry } from "./record-file.ts";
import { textLine } from "./text.ts";
import type { StoredEntry } from "./text.ts";

export const MAX_TEXT_LEN = 1 << 20;
export const HOUR_MS = 3_600_000;
export const GRACE_MS = 60_000;

export type CutPage = { header: PageBody; text: Buffer; next: Cursor };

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

function buildPage(items: Pick<ReadEntry, "entry" | "hash" | "index">[]): { header: PageBody; text: Buffer } {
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
