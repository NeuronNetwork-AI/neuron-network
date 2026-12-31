import type { NowWriting } from "../live/nowWriting.ts";
import type { Phases } from "../live/phaseTypes.ts";
import type { CachedBlock } from "../reading.ts";

export type LiveRead = {
  slot?: number;
  lastSlots?: readonly number[];
  blocks?: readonly CachedBlock[];
  now?: NowWriting | null;
  phases?: Phases | null;
  failed?: boolean;
};
