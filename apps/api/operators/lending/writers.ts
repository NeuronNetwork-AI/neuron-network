import { isKept, readCards, readInvited, readStanding } from "./node-files.ts";

export type ShownCards = { cards: number; cardBytes?: number; shared?: boolean };
export type Writer = { key: string; written: number; late: number; wrong: number; out: boolean } & ShownCards;

export const isOut = (wrong: number, chances: number): boolean => wrong >= chances;

function shownCards(kept: unknown): ShownCards {
  const said = isKept(kept) ? kept : { cards: kept };
  const cards = Number.isInteger(said["cards"]) && (said["cards"] as number) > 0 ? (said["cards"] as number) : 0;
  const cardBytes = said["cardBytes"];
  const hasMemory = cards > 0 && Number.isSafeInteger(cardBytes) && (cardBytes as number) > 0;
  return hasMemory ? { cards, cardBytes: cardBytes as number, shared: said["shared"] === true } : { cards };
}

const byMostWritten = (a: Writer, b: Writer): number => b.written - a.written || a.key.localeCompare(b.key);

export function writers({ dataDir, first, chances, log }: { dataDir: string; first: string[]; chances: number; log?: (line: string) => void }): Writer[] {
  const standing = readStanding(dataDir);
  const cards = readCards(dataDir);
  const row = (key: string): Writer => {
    const { written, late, wrong } = standing[key] || { written: 0, late: 0, wrong: 0 };
    return { key, written, late, wrong, out: isOut(wrong, chances), ...shownCards(cards[key]) };
  };
  return readInvited(dataDir, first, log).map(row).sort(byMostWritten);
}
