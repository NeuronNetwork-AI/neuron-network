export type Waiting = { readonly question: string; readonly arrival: number; readonly needs: number; readonly machines: ReadonlySet<string> };

export class Line {
  readonly #inOrder: Waiting[] = [];
  readonly #naming = new Map<string, Set<Waiting>>();

  add(waiting: Waiting): void {
    this.#inOrder.splice(this.aheadOf(waiting), 0, waiting);
    for (const machine of waiting.machines) this.#namedWith(machine).add(waiting);
  }

  remove(waiting: Waiting): void {
    const at = this.aheadOf(waiting);
    this.#inOrder.splice(at, 1);
    for (const machine of waiting.machines) this.#forget(machine, waiting);
  }

  aheadOf({ arrival }: Waiting): number {
    let [from, to] = [0, this.#inOrder.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if ((this.#inOrder[middle]?.arrival ?? Infinity) < arrival) from = middle + 1;
      else to = middle;
    }
    return from;
  }

  earliestNaming(machine: string, canStart: (waiting: Waiting) => boolean): Waiting | null {
    let earliest: Waiting | null = null;
    for (const waiting of this.#naming.get(machine) ?? []) {
      const comesFirst = earliest === null || waiting.arrival < earliest.arrival;
      if (comesFirst && canStart(waiting)) earliest = waiting;
    }
    return earliest;
  }

  #namedWith(machine: string): Set<Waiting> {
    const named = this.#naming.get(machine) ?? new Set<Waiting>();
    this.#naming.set(machine, named);
    return named;
  }

  #forget(machine: string, waiting: Waiting): void {
    const named = this.#naming.get(machine);
    named?.delete(waiting);
    if (named?.size === 0) this.#naming.delete(machine);
  }
}
