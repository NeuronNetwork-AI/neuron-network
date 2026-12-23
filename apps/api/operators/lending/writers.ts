import fs from "node:fs";
import path from "node:path";

export const STANDING_FILE = "lane-operators.json";
export const INVITED_FILE = "lane-invited.json";
export const REQUESTS_FILE = "lane-requests.json";
export const CARDS_FILE = "lane-cards.json";
export const REQUEST_KEEP_SECS = 14 * 24 * 60 * 60;

export type Standing = { written: number; late: number; wrong: number };
export type JoinStatus = "invited" | "waiting" | "unknown";
export type ShownCards = { cards: number; cardBytes?: number; shared?: boolean };
export type Writer = { key: string; written: number; late: number; wrong: number; out: boolean } & ShownCards;

type Kept = Record<string, unknown>;
const isKept = (value: unknown): value is Kept => typeof value === "object" && value !== null && !Array.isArray(value);
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8"));
export const isMissing = (e: unknown): boolean => e instanceof Error && "code" in e && e.code === "ENOENT";
export const wordsOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function readStanding(dataDir: string): Record<string, Standing> {
  try {
    return readJson(path.join(dataDir, STANDING_FILE)) as Record<string, Standing>;
  } catch (e) {
    if (isMissing(e)) return {};
    throw e;
  }
}

function readCards(dataDir: string): Kept {
  try {
    const kept = readJson(path.join(dataDir, CARDS_FILE));
    return isKept(kept) ? kept : {};
  } catch {
    return {};
  }
}

export function readInvited(dataDir: string, first: string[]): string[] {
  const file = path.join(dataDir, INVITED_FILE);
  try {
    const kept = readJson(file);
    const keys: unknown = isKept(kept) ? kept["keys"] : kept;
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string")) throw new Error("it doesn't list keys");
    return keys;
  } catch (e) {
    if (isMissing(e)) return first;
    console.error(`${file} can't be read (${wordsOf(e)}): the Operators page lists the keys the driver started with`);
    return first;
  }
}

export function readRequests(dataDir: string, now: number): string[] {
  const file = path.join(dataDir, REQUESTS_FILE);
  try {
    const kept = readJson(file);
    if (!isKept(kept)) throw new Error("it isn't a list of requests");
    return Object.keys(kept).filter((key) => now - (kept[key] as number) <= REQUEST_KEEP_SECS);
  } catch (e) {
    if (isMissing(e)) return [];
    console.error(`${file} can't be read (${wordsOf(e)}): nobody is shown as waiting`);
    return [];
  }
}

export function joinStatus(dataDir: string, first: string[], key: string, now = Date.now() / 1000): JoinStatus {
  if (readInvited(dataDir, first).includes(key)) return "invited";
  return readRequests(dataDir, now).includes(key) ? "waiting" : "unknown";
}

function shownCards(kept: unknown): ShownCards {
  const said = isKept(kept) ? kept : { cards: kept };
  const cards = Number.isInteger(said["cards"]) && (said["cards"] as number) > 0 ? (said["cards"] as number) : 0;
  const cardBytes = said["cardBytes"];
  const hasMemory = cards > 0 && Number.isSafeInteger(cardBytes) && (cardBytes as number) > 0;
  return hasMemory ? { cards, cardBytes: cardBytes as number, shared: said["shared"] === true } : { cards };
}

const byMostWritten = (a: Writer, b: Writer): number => b.written - a.written || a.key.localeCompare(b.key);

export function writers(dataDir: string, first: string[], chances: number): Writer[] {
  const standing = readStanding(dataDir);
  const cards = readCards(dataDir);
  const row = (key: string): Writer => {
    const { written, late, wrong } = standing[key] || { written: 0, late: 0, wrong: 0 };
    return { key, written, late, wrong, out: wrong >= chances, ...shownCards(cards[key]) };
  };
  return readInvited(dataDir, first).map(row).sort(byMostWritten);
}
