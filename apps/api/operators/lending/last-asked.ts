import fs from "node:fs";

const MINUTE = 60_000;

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
