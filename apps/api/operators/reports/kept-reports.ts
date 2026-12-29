import { dayOf, daysBefore, startOf } from "./days.ts";
import type { Day } from "./days.ts";
import { differsAt, keptOf } from "./facts.ts";
import type { Fact, ReportEntry } from "./facts.ts";
import { Listing } from "./listing.ts";
import type { OperatorsInfo, PendingChecker, ShownOperator } from "./listing.ts";
import { NewKeys } from "./new-keys.ts";
import { OperatorError } from "./refusals.ts";
import { ReportFiles } from "./report-files.ts";
import type { ReportPaths } from "./report-files.ts";

const HOUR_MS = 3600_000;
const BEGIN_AGAIN_MS = 60_000;
const PER_HOUR = 1200;
const DIFFERENCES_A_DAY = 8;
const TOO_MANY_DIFFERENCES = "This machine has reported as many differing blocks today as are taken.";
const NOT_SAVED = "The report couldn't be saved just now. The next one will do.";

const secondsLeft = (day: Day, now: number): number => Math.max(1, Math.ceil((startOf(daysBefore(day, -1)) - now) / 1000));

export type KeptRules = { chain: string; oddAfter: number; maxBytes: number; now: () => number; log: (line: string) => void };

export class KeptReports {
  readonly #files: ReportFiles;
  readonly #rules: KeptRules;
  readonly #newKeys = new NewKeys();
  #lastHour: number[] = [];
  #turned: Day | null = null;
  #beginAgainAt = 0;
  #listing: Listing | null = null;

  constructor(paths: ReportPaths, rules: KeptRules) {
    this.#files = new ReportFiles(paths);
    this.#rules = { ...rules };
  }

  #turnDay(): Day {
    const now = this.#rules.now();
    const today = dayOf(now);
    const isDue = this.#turned !== today && now >= this.#beginAgainAt;
    if (isDue) this.#begin(today, now);
    return today;
  }

  #begin(today: Day, now: number): void {
    this.#listing = null;
    try {
      this.#files.beginDay(today);
      this.#turned = today;
    } catch (e) {
      this.#beginAgainAt = now + BEGIN_AGAIN_MS;
      this.#rules.log(`operators' reports: the day before couldn't be closed (${(e as Error).message}); trying again in a minute`);
    }
  }

  get #shown(): Listing {
    const { chain, oddAfter } = this.#rules;
    const today = this.#turnDay();
    this.#listing ??= new Listing(this.#files.published, { chain, oddAfter, today });
    return this.#listing;
  }

  publicFile(): string {
    this.#turnDay();
    return this.#files.paths.published;
  }

  list(): ShownOperator[] {
    return this.#shown.list();
  }

  pending(): PendingChecker[] {
    return this.#shown.pending(this.#files.waiting);
  }

  info(): OperatorsInfo {
    return this.#shown.info();
  }

  record(): { bytes: number; head: string | null } {
    this.#turnDay();
    return this.#files.info();
  }

  reset(chain: string): void {
    this.#rules.chain = chain;
    this.#listing = null;
  }

  refuseWhenFull(): void {
    if (this.#files.bytes >= this.#rules.maxBytes) throw new OperatorError("log");
  }

  add(entry: ReportEntry, client: string): void {
    const fact = keptOf(entry)?.fact;
    this.#turnDay();
    if (!fact || this.#isKnown(fact)) return;
    this.#refuseTooMany(fact, client);
    const isDifference = differsAt(fact) !== null;
    const isSaved = isDifference ? this.#files.publish(entry) : this.#files.hold(entry);
    if (!isSaved) throw new OperatorError("down", { message: NOT_SAVED });
    if (isDifference) this.#listing = null;
  }

  #ofKey({ key, genesis }: Fact): Fact[] {
    return [...this.#files.published, ...this.#files.waiting].filter((f) => f.key === key && f.genesis === genesis);
  }

  #isKnown(fact: Fact): boolean {
    return this.#ofKey(fact).some((f) => f.at === fact.at && differsAt(f) === differsAt(fact));
  }

  #refuseTooMany(fact: Fact, client: string): void {
    const now = this.#rules.now();
    const own = this.#ofKey(fact);
    const differences = differsAt(fact) === null ? 0 : own.filter((f) => f.at === fact.at && differsAt(f) !== null).length;
    if (differences >= DIFFERENCES_A_DAY) throw new OperatorError("hour", { message: TOO_MANY_DIFFERENCES, retryIn: secondsLeft(fact.at, now) });
    this.#lastHour = this.#lastHour.filter((at) => now - at < HOUR_MS);
    const isLimited = own.length === 0 || differences > 0;
    const oldest = this.#lastHour[0] ?? now;
    if (isLimited && this.#lastHour.length >= PER_HOUR) throw new OperatorError("hour", { retryIn: Math.ceil((oldest + HOUR_MS - now) / 1000) });
    if (own.length === 0) this.#newKeys.count(client, { now, known: this.#knownKeys() });
    if (isLimited) this.#lastHour.push(now);
  }

  #knownKeys(): number {
    return new Set([...this.#files.published, ...this.#files.waiting].map((f) => f.key)).size;
  }
}
