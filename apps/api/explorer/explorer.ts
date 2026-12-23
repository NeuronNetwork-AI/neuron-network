import type { Call, ReadAnswer } from "./lookup.ts";
import { askNode } from "./node.ts";
import { Reads } from "./reads.ts";
import type { ReadsStats } from "./reads.ts";
import type { ChainInfo } from "./schemas.ts";

const READ_AHEAD_EVERY_MS = 2_000;

type WatchedChain = { url: () => string; node: () => unknown; info: () => ChainInfo };
type Clock = { now: () => number; later: (run: () => void, ms: number) => void };
export type Explorer = { answer: (calls: Call[]) => Promise<ReadAnswer[]>; cost: (calls: Call[]) => number; stats: () => ReadsStats };

const MACHINE_CLOCK: Clock = { now: Date.now, later: (run, ms) => void setTimeout(run, ms).unref() };

async function keepReadingAhead(reads: Reads, later: Clock["later"]): Promise<void> {
  await reads.readAhead().catch(() => {});
  later(() => void keepReadingAhead(reads, later), READ_AHEAD_EVERY_MS);
}

export function openExplorer({ url, node, info }: WatchedChain, { now, later }: Clock = MACHINE_CLOCK): Explorer {
  const reads = new Reads({ ask: askNode(url), node, info, now });
  void keepReadingAhead(reads, later);
  return { answer: (calls) => reads.answer(calls), cost: (calls) => reads.cost(calls), stats: () => reads.stats() };
}
