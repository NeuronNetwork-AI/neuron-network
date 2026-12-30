import type { ShownAnswers } from "./answers.ts";
import type { Fault } from "./daily-report.ts";
import { daysBefore } from "./days.ts";
import type { Day } from "./days.ts";
import { differsAt } from "./facts.ts";
import type { Fact } from "./facts.ts";

export type Verdict = { slot: number; kind: "shared" | "alone" } | { slot: number; kind: "odd"; agree: number };
export type OperatorsInfo = { operators: number; active: number; reports: number };
export type ShownOperator = {
  key: string;
  first: Day;
  last: Day;
  active: boolean;
  reports: number;
  slot: number;
  from: number;
  checked: number;
  agrees: boolean | null;
  disagrees: number | null;
  disagreed: number;
  fault: Fault | null;
  verdict: Verdict | null;
  odd: { at: number[]; after: number };
  solana: number | null;
  answers: ShownAnswers | null;
  software: string;
};
export type PendingChecker = { key: string; job: "checks"; since: Day };
export type Rules = { chain: string; today: Day; oddAfter: number };

type Operator = { key: string; facts: Fact[]; latest: Fact; matched: Fact[]; differs: number[] };

const byDayThenDifference = (a: Fact, b: Fact): number => a.at.localeCompare(b.at) || Number(differsAt(a) !== null) - Number(differsAt(b) !== null);
const isMatch = (f: Fact): boolean => f.agrees === true && f.fault === null && f.slot > f.from && differsAt(f) === null;
const isRecent = (f: Fact, today: Day): boolean => f.at >= daysBefore(today, 1);

function operatorsIn(facts: readonly Fact[], chain: string): Operator[] {
  const byKey = new Map<string, Fact[]>();
  for (const fact of facts.filter((f) => f.genesis === chain)) {
    const own = byKey.get(fact.key);
    if (own) own.push(fact);
    else byKey.set(fact.key, [fact]);
  }
  return [...byKey].flatMap(([key, arrived]) => {
    const own = arrived.sort(byDayThenDifference);
    const latest = own.at(-1);
    const differs = own.map(differsAt).filter((slot) => slot !== null);
    return latest ? [{ key, facts: own, latest, matched: own.filter(isMatch), differs: [...new Set(differs)] }] : [];
  });
}

export class Listing {
  readonly #rules: Rules;
  readonly #known: Operator[];
  readonly #qualified: Operator[];
  #listed: ShownOperator[] | null = null;

  constructor(published: readonly Fact[], rules: Rules) {
    this.#rules = rules;
    this.#known = operatorsIn(published, rules.chain);
    this.#qualified = this.#known.filter((o) => o.matched.length > 0);
  }

  #verdict(operator: Operator, slot: number): Verdict {
    const others = this.#qualified.filter((other) => other !== operator);
    if (others.some((other) => other.differs.includes(slot))) return { slot, kind: "shared" };
    const agree = others.filter((other) => other.matched.some((f) => f.from < slot && slot <= f.slot)).length;
    return agree ? { slot, kind: "odd", agree } : { slot, kind: "alone" };
  }

  #oddBlocks(operator: Operator): number[] {
    return operator.differs.filter((slot) => this.#verdict(operator, slot).kind === "odd");
  }

  #shown(operator: Operator): ShownOperator {
    const { key, facts, latest } = operator;
    const { since, at, slot, from, agrees, disagrees, fault, solana, answers, software } = latest;
    const differs = differsAt(latest);
    const odd = { at: this.#oddBlocks(operator), after: this.#rules.oddAfter };
    const disagreed = facts.filter((f) => differsAt(f) !== null).length;
    const verdict = differs === null ? null : this.#verdict(operator, differs);
    return { key, first: since, last: at, active: isRecent(latest, this.#rules.today), reports: facts.length, slot, from, checked: slot - from, agrees, disagrees, disagreed, fault, verdict, odd, solana, answers, software };
  }

  list(): ShownOperator[] {
    this.#listed ??= this.#ordered();
    return this.#listed;
  }

  #ordered(): ShownOperator[] {
    const shown = this.#qualified.map((operator) => this.#shown(operator)).filter(({ odd }) => odd.at.length < odd.after);
    return shown.sort((a, b) => Number(b.active) - Number(a.active) || a.first.localeCompare(b.first) || a.key.localeCompare(b.key));
  }

  info(): OperatorsInfo {
    const listed = this.list();
    return { operators: listed.length, active: listed.filter((o) => o.active).length, reports: listed.reduce((sum, o) => sum + o.reports, 0) };
  }

  pending(waiting: readonly Fact[]): PendingChecker[] {
    const { chain, today } = this.#rules;
    const known = new Set(this.#known.map((o) => o.key));
    const arrived = operatorsIn(waiting, chain).filter((o) => !known.has(o.key));
    const joining = [...this.#known.filter((o) => o.matched.length === 0), ...arrived];
    return joining
      .filter((o) => o.differs.length === 0 && isRecent(o.latest, today))
      .map(({ key, latest }): PendingChecker => ({ key, job: "checks", since: latest.since }))
      .sort((a, b) => a.since.localeCompare(b.since) || a.key.localeCompare(b.key));
  }
}
