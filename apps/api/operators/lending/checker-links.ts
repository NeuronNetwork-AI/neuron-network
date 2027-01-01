import { readLinks, wordsOf } from "./node-files.ts";

const DAY_MS = 86_400_000;

type Keyed = { key: string };
type Reports = { list: () => Keyed[]; pending: () => Keyed[] };
type LinksAsked = { dataDir: string | null; now: number; log: (line: string) => void };

export function keysOf(...lists: Keyed[][]): ReadonlySet<string> {
  return new Set(lists.flat().map(({ key }) => key));
}

export function checkerKeys(reports: Reports | null): () => ReadonlySet<string> {
  return () => (reports ? keysOf(reports.list(), reports.pending()) : new Set());
}

export function linkedBeforeToday({ dataDir, now, log }: LinksAsked): (key: string) => boolean | null {
  if (!dataDir) return () => null;
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  try {
    const links = readLinks(dataDir);
    return (key) => {
      const link = links.get(key);
      return link !== undefined && link.at * 1000 < today;
    };
  } catch (e) {
    log(`operators: which machines that check are linked can't be read (${wordsOf(e)})`);
    return () => null;
  }
}
