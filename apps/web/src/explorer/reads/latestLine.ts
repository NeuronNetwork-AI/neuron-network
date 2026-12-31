import type { Phases } from "../live/phaseTypes.ts";
import type { Turn } from "../live/parseTurn.ts";
import { turnPhases } from "../live/turnPhases.ts";
import { speaker } from "../live/turns.ts";
import { LANE } from "../programs/labels.ts";
import { liveNow, onLane } from "../reading.ts";
import type { Reading } from "../reading.ts";
import { Stale } from "../rpc/errors.ts";

export type LatestLine = { readonly turn: Turn; readonly phases: Phases };

function latestTurnFor(reading: Reading, address: string, isLlmProgram: boolean) {
  const chain = liveNow(reading);
  if (!chain) return undefined;
  const who = speaker(chain, address);
  if (who) return chain.turns.find((turn) => turn.who === who.id);
  const runsTheStory = onLane(reading)
    ? address === chain.session || address === LANE
    : isLlmProgram;
  return runsTheStory ? chain.turns[0] : undefined;
}

export async function latestLine(
  reading: Reading,
  address: string,
  isLlmProgram: boolean,
): Promise<LatestLine | null> {
  const turn = latestTurnFor(reading, address, isLlmProgram);
  if (!turn?.slots) return null;
  try {
    return { turn, phases: await turnPhases(reading, turn) };
  } catch (error) {
    if (error instanceof Stale) throw error;
    return null;
  }
}
