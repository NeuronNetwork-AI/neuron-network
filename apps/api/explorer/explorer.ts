import { askNode } from "./node.ts";
import type { Call, ReadAnswer } from "./lookup.ts";
import { Reads } from "./reads.ts";
import type { ReadsStats } from "./reads.ts";
import type { ChainInfo } from "./schemas.ts";

const READ_AHEAD_EVERY_MS = 2_000;

export type WatchedChain = { url: () => string; node: () => unknown; info: () => ChainInfo };
export type Explorer = { answer: (calls: Call[]) => Promise<ReadAnswer[]>; cost: (calls: Call[]) => number; info: () => ChainInfo; stats: () => ReadsStats };

async function keepReadingAhead(reads: Reads): Promise<void> {
  await reads.readAhead().catch(() => {});
  setTimeout(() => void keepReadingAhead(reads), READ_AHEAD_EVERY_MS).unref();
}

export function openExplorer({ url, node, info }: WatchedChain): Explorer {
  const reads = new Reads({ ask: askNode(url), node, info, now: Date.now });
  void keepReadingAhead(reads);
  return { answer: (calls) => reads.answer(calls), cost: (calls) => reads.cost(calls), info, stats: () => reads.stats() };
}
