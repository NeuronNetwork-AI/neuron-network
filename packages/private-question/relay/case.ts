import type { SignedBy, TwoSigned } from "./orders.ts";
import type { Waiting } from "./line.ts";

const PAIR = 2;

export type Question = { readonly id: string; readonly group: readonly string[]; readonly bytes: number };
type Run = { ended: "written" | "refused" | null; signed: SignedBy | null };

export class Case {
  readonly question: Question;
  readonly disagreements: TwoSigned[] = [];
  readonly runs = new Map<string, Run>();
  waiting: Waiting | null = null;
  askedToSignAt = 0;
  readonly #arrival: number;
  readonly #leftOut = new Set<string>();

  constructor(question: Question, arrival: number) {
    this.question = question;
    this.#arrival = arrival;
  }

  get attempt(): number {
    return this.#leftOut.size;
  }

  get isWritten(): boolean {
    return this.#endedAs("written").length === PAIR;
  }

  get hasEnded(): boolean {
    return this.#endedAs("written").length + this.#endedAs("refused").length === PAIR;
  }

  get refusing(): readonly string[] {
    return this.#endedAs("refused");
  }

  get signatures(): TwoSigned | null {
    const [one, other] = [...this.runs.values()].map(({ signed }) => signed);
    return one && other ? [one, other] : null;
  }

  begin(machines: readonly string[]): void {
    this.waiting = null;
    for (const machine of machines) this.runs.set(machine, { ended: null, signed: null });
  }

  leaveOut(machine: string): void {
    this.runs.delete(machine);
    this.#leftOut.add(machine);
    for (const run of this.runs.values()) run.signed = null;
  }

  whatIsMissing(): Waiting | null {
    const isStillToTry = (machine: string) => !this.#leftOut.has(machine) && !this.runs.has(machine);
    const machines = new Set(this.question.group.filter(isStillToTry));
    const needs = PAIR - this.runs.size;
    return machines.size < needs ? null : { question: this.question.id, arrival: this.#arrival, needs, machines };
  }

  #endedAs(how: "written" | "refused"): string[] {
    return [...this.runs].filter(([, { ended }]) => ended === how).map(([machine]) => machine);
  }
}
