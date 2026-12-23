import fs from "node:fs";
import type { JoiningMachine } from "./lending/lending.ts";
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

export class LastAsked {
  readonly #file: string;
  readonly #every: number;
  readonly #log: (line: string) => void;
  readonly #at: Map<string, number>;
  #changed = false;
  #savedAt = 0;

  constructor(file: string, { every = MINUTE, log = console.error }: { every?: number; log?: (line: string) => void } = {}) {
    this.#file = file;
    this.#every = every;
    this.#log = log;
    this.#at = new Map(Object.entries(this.#read()));
  }

  #read(): Record<string, number> {
    try {
      const kept: unknown = JSON.parse(fs.readFileSync(this.#file, "utf8"));
      if (!kept || typeof kept !== "object" || Array.isArray(kept)) throw new Error("it isn't a list of keys and times");
      return Object.fromEntries(Object.entries(kept).filter(([, at]) => Number.isFinite(at)));
    } catch (e) {
      const { code, message } = e as NodeJS.ErrnoException;
      if (code !== "ENOENT") this.#log(`${this.#file} can't be read (${message}): no writer shows as reconnecting`);
      return {};
    }
  }

  note(key: string, at: number): void {
    this.#at.set(key, at);
    this.#changed = true;
    if (at - this.#savedAt >= this.#every) this.save(at);
  }

  last(key: string): number | null {
    return this.#at.get(key) ?? null;
  }

  save(at = Date.now()): void {
    if (!this.#changed) return;
    const next = `${this.#file}.next`;
    try {
      fs.writeFileSync(next, JSON.stringify(Object.fromEntries(this.#at)));
      fs.renameSync(next, this.#file);
      this.#changed = false;
      this.#savedAt = at;
    } catch (e) {
      this.#log(`${this.#file} couldn't be saved (${(e as Error).message})`);
    }
  }
}
