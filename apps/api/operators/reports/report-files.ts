import fs from "node:fs";
import { AppendLog, eachEntry } from "../../append-log/index.ts";
import { daysBefore } from "./days.ts";
import type { Day } from "./days.ts";
import { keptOf } from "./facts.ts";
import type { Fact, Kept, ReportEntry } from "./facts.ts";

export const KEPT_DAYS = 30;

export type ReportPaths = { published: string; waiting: string };
export type PathsBeside = ReportPaths & { dayEnds: string };
type KeptLog = { log: AppendLog; kept: Kept[] };

export const pathsBeside = (oldLog: string): PathsBeside => {
  const start = oldLog.replace(/\.jsonl$/, "");
  return { published: `${start}-by-day.jsonl`, waiting: `${start}-today.jsonl`, dayEnds: `${start}-day-ends.json` };
};

function readKept(file: string): Kept[] {
  const kept: Kept[] = [];
  if (!fs.existsSync(file)) return kept;
  eachEntry(file, (logged) => {
    const read = keptOf(logged);
    if (read) kept.push(read);
  });
  return kept;
}

const opened = (file: string): KeptLog => ({ log: new AppendLog(file), kept: readKept(file) });

function keptSince(file: string, first: Day): KeptLog {
  const dayOfLine = (line: string): string => (JSON.parse(line) as { at: string }).at;
  const lines = fs.readFileSync(file, "utf8").split("\n").filter((line) => line !== "" && dayOfLine(line) >= first);
  const next = `${file}.next`;
  fs.writeFileSync(next, lines.map((line) => `${line}\n`).join(""));
  fs.renameSync(next, file);
  return opened(file);
}

const byDayThenKey = (a: Kept, b: Kept): number => a.fact.at.localeCompare(b.fact.at) || a.fact.key.localeCompare(b.fact.key) || a.fact.id.localeCompare(b.fact.id);

export class ReportFiles {
  readonly paths: ReportPaths;
  #published: KeptLog;
  #waiting: KeptLog;

  constructor(paths: ReportPaths) {
    this.paths = paths;
    this.#published = opened(paths.published);
    this.#waiting = opened(paths.waiting);
  }

  get bytes(): number {
    return this.#published.log.bytes + this.#waiting.log.bytes;
  }

  get published(): Fact[] {
    return this.#published.kept.map(({ fact }) => fact);
  }

  get waiting(): Fact[] {
    return this.#waiting.kept.map(({ fact }) => fact);
  }

  info(): { bytes: number; head: string | null } {
    return this.#published.log.info();
  }

  hold(entry: ReportEntry): boolean {
    return this.#add(this.#waiting, entry);
  }

  publish(entry: ReportEntry): boolean {
    return this.#add(this.#published, entry);
  }

  #add(to: KeptLog, entry: ReportEntry): boolean {
    const kept = keptOf(entry);
    if (!kept || !to.log.add(entry)) return false;
    to.kept.push(kept);
    return true;
  }

  beginDay(today: Day): void {
    const isOver = ({ fact }: Kept): boolean => fact.at < today;
    const over = this.#waiting.kept.filter(isOver).sort(byDayThenKey);
    if (!over.every((kept) => this.#publishOnce(kept))) throw new Error("a day's reports couldn't be added to the public log");
    if (over.length > 0) this.#waiting = keptSince(this.paths.waiting, today);
    const first = daysBefore(today, KEPT_DAYS);
    if (this.#published.kept.some(({ fact }) => fact.at < first)) this.#published = keptSince(this.paths.published, first);
  }

  #publishOnce({ entry, fact }: Kept): boolean {
    return this.#published.kept.some((kept) => kept.fact.id === fact.id) || this.publish(entry);
  }
}
