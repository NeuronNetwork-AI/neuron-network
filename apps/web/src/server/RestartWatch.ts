import {
  afterCall,
  afterSlowCall,
  isRestarting,
  NO_SIGNS,
  SLOW_AFTER_MS,
  TROUBLE_LASTS_MS,
} from "./restart.ts";
import type { CallOutcome, RestartSigns } from "./restart.ts";
import { isRecord } from "./records.ts";

export type Patience = "slow-means-restarting" | "may-take-long";

async function outcomeOf(response: Response): Promise<CallOutcome> {
  if (response.status !== 503) return "ok";
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  return isRecord(body) && body["error"] === "down" ? "down" : "ok";
}

export class RestartWatch {
  #signs = NO_SIGNS;
  #recheck: ReturnType<typeof setTimeout> | undefined;
  readonly #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly isUpdating = (): boolean => isRestarting(this.#signs, Date.now());

  async follow(answer: Promise<Response>, patience: Patience): Promise<Response> {
    let wasSlow = false;
    const markSlow = () => {
      wasSlow = true;
      this.#update(afterSlowCall(this.#signs));
    };
    const timer = patience === "may-take-long" ? undefined : setTimeout(markSlow, SLOW_AFTER_MS);
    const finish = (outcome: CallOutcome) => {
      clearTimeout(timer);
      this.#update(afterCall(this.#signs, { outcome, wasSlow, at: Date.now() }));
    };
    answer.then(outcomeOf).then(finish, () => finish("failed"));
    return answer;
  }

  #update(signs: RestartSigns): void {
    this.#signs = signs;
    this.#tell();
    clearTimeout(this.#recheck);
    if (this.isUpdating() && signs.slowCalls === 0 && signs.lastTroubleAt !== null) {
      const hidesInMs = signs.lastTroubleAt + TROUBLE_LASTS_MS - Date.now();
      this.#recheck = setTimeout(() => this.#tell(), hidesInMs);
    }
  }

  #tell(): void {
    this.#listeners.forEach((listener) => listener());
  }
}
