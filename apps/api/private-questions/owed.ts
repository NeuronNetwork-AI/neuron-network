export type Debt = { readonly machine: string; readonly question: string };
export type What = { readonly tell: "start" | "piece" } | { readonly tell: "signature"; readonly attempt: number };
type Due = { readonly what: What; readonly by: number };

export class Owed {
  readonly #due = new Map<string, Map<string, Due>>();

  expect({ machine, question }: Debt, what: What, by: number): void {
    const due = this.#due.get(machine) ?? new Map<string, Due>();
    this.#due.set(machine, due.set(question, { what, by }));
  }

  settle({ machine, question }: Debt): void {
    const due = this.#due.get(machine);
    due?.delete(question);
    if (due?.size === 0) this.#due.delete(machine);
  }

  whatOwes({ machine, question }: Debt): What | null {
    return this.#due.get(machine)?.get(question)?.what ?? null;
  }

  owesAny(machine: string): boolean {
    return this.#due.has(machine);
  }

  overdue(now: number): Debt[] {
    return [...this.#due].flatMap(([machine, due]) => [...due].filter(([, { by }]) => by < now).map(([question]) => ({ machine, question })));
  }
}
