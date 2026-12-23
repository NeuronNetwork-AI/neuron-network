import type { GuestStatus, StoryLine } from "./guests.ts";

const WAIT_STEP_SECS = 10;
const WAIT_STEP_MS = WAIT_STEP_SECS * 1000;

export type ShownVisit = {
  state: GuestStatus["state"];
  staying?: true | undefined;
  ahead?: number;
  wait?: number | null;
  lines?: StoryLine[] | undefined;
  was?: string | undefined;
  again?: number;
};

function waitSecs(turns: number, turnMs: number): number | null {
  if (!turnMs) return null;
  return Math.max(WAIT_STEP_SECS, Math.ceil((turns * turnMs) / WAIT_STEP_MS) * WAIT_STEP_SECS);
}

export function shownVisit(status: GuestStatus, turnMs: number): ShownVisit {
  if (status.state === "waiting") return { state: status.state, ahead: status.ahead, wait: waitSecs(status.turns, turnMs) };
  if (status.state === "now") return { state: status.state, staying: status.staying, lines: status.lines };
  return { state: status.state, lines: status.last?.lines, was: status.last?.name, again: status.again };
}
