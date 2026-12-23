import { askNode } from "./node.ts";
import { Reads } from "./reads.ts";
import type { ChainInfo } from "./schemas.ts";

const READ_AHEAD_EVERY_MS = 2_000;

export type WatchedChain = { url: () => string; node: () => unknown; info: () => ChainInfo };
export type Explorer = Pick<Reads, "answer" | "cost" | "info" | "stats">;

async function keepReadingAhead(reads: Reads): Promise<void> {
  await reads.readAhead().catch(() => {});
  setTimeout(() => void keepReadingAhead(reads), READ_AHEAD_EVERY_MS).unref();
}

export function openExplorer({ url, node, info }: WatchedChain): Explorer {
  const reads = new Reads({ ask: askNode(url), node, info, now: Date.now });
  void keepReadingAhead(reads);
  return reads;
}
