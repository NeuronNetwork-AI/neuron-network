import { whoseTurn } from "../live/turns.ts";
import type { LiveChain } from "../live/liveChain.ts";
import { describeContext } from "../reading.ts";
import type { Reading } from "../reading.ts";
import { laneStages, stepStages } from "../words/phaseStages.ts";
import type { PhaseTable } from "../words/phaseStages.ts";
import type { Phases } from "../live/phaseTypes.ts";
import type { Explorer } from "./explorer.ts";
import type { LiveRead } from "./liveRead.ts";
import { publish } from "./publish.ts";

export function phaseTableOf(reading: Reading, phases: Phases): PhaseTable {
  const { promptOf, shared } = describeContext(reading);
  return phases.kind === "lane"
    ? laneStages(phases, promptOf)
    : stepStages(phases, shared, promptOf);
}

export function showsLatestLine(chain: LiveChain, { phases, failed }: LiveRead): boolean {
  const [last] = chain.turns;
  return Boolean(last?.slots) && phases !== null && !(failed && !phases);
}

function shownKeys(chain: LiveChain, read: LiveRead): string[] {
  const turns = chain.turns.slice(0, 6).map((turn) => `turn${turn.n}`);
  const blocks = (read.blocks ?? []).slice(-8).map((block) => `block${block.slot}`);
  return [...turns, ...blocks];
}

export function drawLive(
  explorer: Explorer,
  reading: Reading,
  read: LiveRead,
  isWhole: boolean,
): void {
  const { chain } = reading;
  if (!chain) return;
  reading.check();
  const { last } = whoseTurn(chain, read.lastSlots);
  const lastTime = last?.slots ? reading.caches.blocks.get(last.slots[1])?.time : undefined;
  const phaseTable = read.phases ? phaseTableOf(reading, read.phases) : undefined;
  const fresh = isWhole
    ? explorer.fresh(`live:${chain.chain}`, shownKeys(chain, read))
    : new Set<string>();
  const screen = { kind: "live" as const, chain, read: { ...read }, lastTime, phaseTable, fresh };
  publish(explorer, screen, showsLatestLine(chain, read) ? 6 : 5);
}
