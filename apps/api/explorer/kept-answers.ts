const KEEP_CHARACTERS = 24 * 1024 * 1024;
const KEEP_EACH_CHARACTERS = 2 * 1024 * 1024;

type Kept = { json: string; until: number };

export class KeptAnswers {
  readonly #leastUsedFirst = new Map<string, Kept>();
  readonly #now: () => number;
  #characters = 0;

  constructor(now: () => number) {
    this.#now = now;
  }

  get size(): number {
    return this.#leastUsedFirst.size;
  }

  get characters(): number {
    return this.#characters;
  }

  has(key: string): boolean {
    const kept = this.#leastUsedFirst.get(key);
    return kept !== undefined && kept.until > this.#now();
  }

  get(key: string): string | null {
    const kept = this.#leastUsedFirst.get(key);
    if (!kept) return null;
    if (kept.until <= this.#now()) {
      this.#drop(key);
      return null;
    }
    this.#leastUsedFirst.delete(key);
    this.#leastUsedFirst.set(key, kept);
    return kept.json;
  }

  keep(key: string, json: string, until: number): void {
    this.#drop(key);
    const characters = key.length + json.length;
    if (characters > KEEP_EACH_CHARACTERS) return;
    this.#leastUsedFirst.set(key, { json, until });
    this.#characters += characters;
    for (const leastUsed of this.#leastUsedFirst.keys()) {
      if (this.#characters <= KEEP_CHARACTERS) break;
      this.#drop(leastUsed);
    }
  }

  #drop(key: string): void {
    const kept = this.#leastUsedFirst.get(key);
    if (!kept) return;
    this.#leastUsedFirst.delete(key);
    this.#characters -= key.length + kept.json.length;
  }
}
