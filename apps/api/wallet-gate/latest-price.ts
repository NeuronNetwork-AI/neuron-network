import { HolderError } from "./holder-error.ts";
import { type Limits, MINUTE_MS } from "./limits.ts";
import { type Log, messageOf } from "./outside.ts";
import type { Price } from "./token-price.ts";

type PriceAt = Price & { at: number };

export class LatestPrice {
  #last: PriceAt | null = null;
  #asking: Promise<PriceAt> | null = null;
  #saidAt = -Infinity;
  #read: () => Promise<Price>;
  #onPrice: (at: number, usd: number) => void;
  #now: () => number;
  #limits: Limits;
  #log: Log;

  constructor({ read, onPrice, now, limits, log }: { read: () => Promise<Price>; onPrice: (at: number, usd: number) => void; now: () => number; limits: Limits; log: Log }) {
    this.#read = read;
    this.#onPrice = onPrice;
    this.#now = now;
    this.#limits = limits;
    this.#log = log;
  }

  get last(): Price | null {
    return this.#last;
  }

  current(): Promise<Price> {
    const last = this.#last;
    return last && this.#now() - last.at < this.#limits.priceMs ? Promise.resolve(last) : this.refresh();
  }

  async refresh(): Promise<Price> {
    const now = this.#now();
    const last = this.#last;
    this.#asking ??= this.#ask().finally(() => {
      this.#asking = null;
    });
    try {
      return await this.#asking;
    } catch (e) {
      this.#say(e, now, last);
      if (last && now - last.at < this.#limits.priceMs + this.#limits.graceMs) return last;
      throw new HolderError("price", 503, "NEURON's price couldn't be checked just now. Try again in a minute.", 60);
    }
  }

  #ask(): Promise<PriceAt> {
    return Promise.resolve()
      .then(() => this.#read())
      .then((told) => this.#keep(told));
  }

  #keep(told: Price): PriceAt {
    if (!told || !(told.usd > 0) || !Number.isInteger(told.decimals)) throw new Error("not a price");
    const price = { at: this.#now(), usd: told.usd, decimals: told.decimals };
    this.#last = price;
    this.#onPrice(price.at, price.usd);
    return price;
  }

  #say(error: unknown, now: number, last: PriceAt | null): void {
    if (now - this.#saidAt < MINUTE_MS) return;
    this.#saidAt = now;
    const stands = last ? `; the one from ${Math.round((now - last.at) / MINUTE_MS)} min ago stands` : "";
    this.#log(`holders: NEURON's price couldn't be asked (${messageOf(error)})${stands}`);
  }
}
