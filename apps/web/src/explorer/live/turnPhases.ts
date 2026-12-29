import type { Reading } from "../reading.ts";
import { groupLane } from "./lanePhases.ts";
import type { Phases } from "./phaseTypes.ts";
import type { Turn } from "./parseTurn.ts";
import { groupSteps } from "./stepPhases.ts";
import { turnPhasesFrom } from "./turnBlocks.ts";
import { tailOf } from "./turns.ts";

export function turnPhases(reading: Reading, turn: Turn): Promise<Phases> {
  const lane = Boolean(reading.chain?.lane);
  const lastSlot = (turn.slots?.[1] ?? -1) + (lane ? 2 : tailOf(reading.chain));
  return turnPhasesFrom(reading, turn, lastSlot, (blocks) =>
    lane ? groupLane(reading, turn, blocks) : groupSteps(reading, turn.session, blocks),
  );
}
