export type CallOutcome = "ok" | "down" | "failed";

export type RestartSigns = {
  readonly slowCalls: number;
  readonly lastTroubleAt: number | null;
};

export type FinishedCall = {
  readonly outcome: CallOutcome;
  readonly wasSlow: boolean;
  readonly at: number;
};

export const SLOW_AFTER_MS = 4_000;
export const TROUBLE_LASTS_MS = 60_000;
export const NO_SIGNS: RestartSigns = { slowCalls: 0, lastTroubleAt: null };

export function afterSlowCall(signs: RestartSigns): RestartSigns {
  return { ...signs, slowCalls: signs.slowCalls + 1 };
}

function troubleAfter(signs: RestartSigns, call: FinishedCall): number | null {
  if (call.outcome === "ok") return null;
  return call.outcome === "down" || call.wasSlow ? call.at : signs.lastTroubleAt;
}

export function afterCall(signs: RestartSigns, call: FinishedCall): RestartSigns {
  return {
    slowCalls: signs.slowCalls - (call.wasSlow ? 1 : 0),
    lastTroubleAt: troubleAfter(signs, call),
  };
}

export function isRestarting({ slowCalls, lastTroubleAt }: RestartSigns, now: number): boolean {
  if (slowCalls > 0) return true;
  return lastTroubleAt !== null && now - lastTroubleAt < TROUBLE_LASTS_MS;
}
