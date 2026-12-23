export class ValueStore<State extends object> {
  readonly #listeners = new Set<() => void>();
  readonly #beforeChange: (before: State, after: State) => void;
  #state: State;

  constructor(initial: State, beforeChange: (before: State, after: State) => void = () => {}) {
    this.#state = initial;
    this.#beforeChange = beforeChange;
  }

  readonly state = (): State => this.#state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  set(next: State): void {
    this.#beforeChange(this.#state, next);
    this.#state = next;
    this.#listeners.forEach((listener) => listener());
  }

  change(changes: Partial<State>): void {
    this.set({ ...this.#state, ...changes });
  }
}
