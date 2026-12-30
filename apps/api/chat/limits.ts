export const LIMITS = {
  textMax: 500,
  maxNew: 192,
  maxSeq: 1024,
  slots: 3,
  running: 2,
  queueMax: 12,
  perClientChats: 3,
  perClientHour: 40,
  maxChats: 300,
  keepTurns: 40,
  idleMs: 30 * 60_000,
  watchedIdleMs: 3 * 3600_000,
  progressMs: 1000,
};

export type Limits = typeof LIMITS;
export type Log = (line: string) => void;

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
