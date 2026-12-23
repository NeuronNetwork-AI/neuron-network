import type { JoiningMachine } from "./lending/machines.ts";
import type { Writer } from "./lending/writers.ts";
import type { OperatorsList, PendingChecker, ShownOperator } from "./reports/operators.ts";

const MINUTE = 60_000;
const JOBS = {
  write: { workingWithin: 5 * MINUTE, nextBy: 0 },
  check: { workingWithin: 12 * MINUTE, nextBy: 12 * MINUTE },
};
export const GRACE = 2 * MINUTE;

export type Machines = { checked: OperatorsList; writers: Writer[] | null; pending: (JoiningMachine | PendingChecker)[] };
export type ShownMachines = Omit<OperatorsList, "list"> & {
  list: (ShownOperator & { reconnecting: boolean })[];
  writers: (Writer & { reconnecting: boolean })[] | null;
  pending: Machines["pending"];
};

export function reconnecting({ job, startedAt, now, last }: { job: keyof typeof JOBS; startedAt: number; now: number; last: number | null }): boolean {
  const rule = JOBS[job];
  if (!rule) throw new Error(`no job called ${job}`);
  if (last === null || !Number.isFinite(last) || last >= startedAt) return false;
  if (startedAt - last > rule.workingWithin) return false;
  return now < Math.max(startedAt + GRACE, last + rule.nextBy);
}

export function withReconnecting({ checked, writers, pending }: Machines, { startedAt, now, lastAsked }: { startedAt: number; now: number; lastAsked: (key: string) => number | null }): ShownMachines {
  const back = (job: keyof typeof JOBS, last: number | null) => reconnecting({ job, startedAt, now, last });
  return {
    ...checked,
    list: checked.list.map((c) => ({ ...c, reconnecting: back("check", Date.parse(c.last)) })),
    writers: writers && writers.map((w) => ({ ...w, reconnecting: !w.out && back("write", lastAsked(w.key)) })),
    pending,
  };
}
