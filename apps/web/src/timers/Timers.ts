export class Timers {
  readonly #stoppers = new Set<() => void>();
  #isStopped = false;

  get isStopped(): boolean {
    return this.#isStopped;
  }

  later(ms: number, run: () => void): () => void {
    const timer = setTimeout(run, ms);
    return this.#keep(() => clearTimeout(timer));
  }

  every(ms: number, run: () => void): () => void {
    const timer = setInterval(run, ms);
    return this.#keep(() => clearInterval(timer));
  }

  wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.later(ms, resolve));
  }

  stop(): void {
    this.#isStopped = true;
    this.#stoppers.forEach((stop) => stop());
    this.#stoppers.clear();
  }

  #keep(stop: () => void): () => void {
    this.#stoppers.add(stop);
    return stop;
  }
}
