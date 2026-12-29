import type { Writer } from "./lending/writers.ts";

const MINUTE = 60_000;
const WORKING_WITHIN = 5 * MINUTE;
export const GRACE = 2 * MINUTE;

export type ShownWriter = Writer & { reconnecting: boolean };
type Asked = { startedAt: number; now: number; last: number | null };

export function reconnecting({ startedAt, now, last }: Asked): boolean {
  if (last === null || !Number.isFinite(last) || last >= startedAt) return false;
  const wasWorking = startedAt - last <= WORKING_WITHIN;
  return wasWorking && now < startedAt + GRACE;
}

export function withReconnecting(writers: Writer[], { startedAt, now, lastAsked }: { startedAt: number; now: number; lastAsked: (key: string) => number | null }): ShownWriter[] {
  return writers.map((w) => ({ ...w, reconnecting: !w.out && reconnecting({ startedAt, now, last: lastAsked(w.key) }) }));
}
