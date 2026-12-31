import fs from "node:fs";
import path from "node:path";

export const LINKS_FILE = "lane-links.json";
export const STANDING_FILE = "lane-operators.json";
export const INVITED_FILE = "lane-invited.json";
export const REQUESTS_FILE = "lane-requests.json";
export const CARDS_FILE = "lane-cards.json";
export const REQUEST_KEEP_SECS = 14 * 24 * 60 * 60;

export type Standing = { written: number; late: number; wrong: number };
export type Link = { wallet: string; at: number; letIn: boolean };
type Log = (line: string) => void;

export type Kept = Record<string, unknown>;
export const isKept = (value: unknown): value is Kept => typeof value === "object" && value !== null && !Array.isArray(value);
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

export function readCards(dataDir: string): Kept {
  try {
    const kept = readJson(path.join(dataDir, CARDS_FILE));
    return isKept(kept) ? kept : {};
  } catch {
    return {};
  }
}

export function readInvited(dataDir: string, first: string[], log: Log = console.error): string[] {
  const file = path.join(dataDir, INVITED_FILE);
  try {
    const kept = readJson(file);
    const keys: unknown = isKept(kept) ? kept["keys"] : kept;
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string")) throw new Error("it doesn't list keys");
    return keys;
  } catch (e) {
    if (isMissing(e)) return first;
    log(`${file} can't be read (${wordsOf(e)}): the Operators page lists the keys the driver started with`);
    return first;
  }
}

export function readRequests(dataDir: string, now: number, log: Log = console.error): string[] {
  const file = path.join(dataDir, REQUESTS_FILE);
  try {
    const kept = readJson(file);
    if (!isKept(kept)) throw new Error("it isn't a list of requests");
    return Object.keys(kept).filter((key) => now - (kept[key] as number) <= REQUEST_KEEP_SECS);
  } catch (e) {
    if (isMissing(e)) return [];
    log(`${file} can't be read (${wordsOf(e)}): nobody is shown as waiting`);
    return [];
  }
}

export function readLinks(dataDir: string): Map<string, Link> {
  let kept: unknown;
  try {
    kept = JSON.parse(fs.readFileSync(path.join(dataDir, LINKS_FILE), "utf8"));
  } catch (e) {
    if (isMissing(e)) return new Map();
    throw e;
  }
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) throw new Error(`${LINKS_FILE} isn't a list of links`);
  return new Map(Object.entries(kept as Record<string, Link>).map(([machine, l]) => [machine, { wallet: l.wallet, at: l.at, letIn: l.letIn === true }]));
}
