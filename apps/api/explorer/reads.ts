import { modelWidth } from "./account-bytes.ts";
import { KeptAnswers } from "./kept-answers.ts";
import type { Ask, Call, ReadAnswer } from "./lookup.ts";
import { headOf, OVERVIEW, readOverview } from "./overview.ts";
import type { Account } from "./overview.ts";
import { NO_ANSWER } from "./refusals.ts";
import type { ChainInfo } from "./schemas.ts";

const MOMENT_MS = 1_000;
const READ_AHEAD_MS = 10_000;
const KEPT_PER_CALL = 5;
const TENTH_OF_A_MB = 1024 * 1024 / 10;
const NEVER_CHANGE: ReadonlySet<string> = new Set(["getBlock", "getTransaction", "getGenesisHash"]);
const READ_ACCOUNTS: ReadonlySet<string> = new Set(["getAccountInfo", "getMultipleAccounts"]);

type Memory = { node: unknown; kept: KeptAnswers; asking: Map<string, Promise<ReadAnswer>>; lineSlots: string | null; readAheadAt: number | null; width: number | null };

export type ReadsStats = { ready: boolean; hits: number; misses: number; kept: number; megabytes: number };
type ReadsParts = { ask: Ask; node: () => unknown; info: () => ChainInfo; now: () => number };

export const keyOf = ([method, params]: Call): string => `${method} ${JSON.stringify(params ?? [])}`;

function accountsAsked(params: unknown): unknown[] {
  const [asked = []] = Array.isArray(params) ? params : [];
  return [asked].flat();
}

export class Reads {
  readonly #info: () => ChainInfo;
  readonly #ask: Ask;
  readonly #node: () => unknown;
  readonly #now: () => number;
  #memory: Memory;
  #hits = 0;
  #misses = 0;

  constructor({ ask, node, info, now }: ReadsParts) {
    this.#info = info;
    this.#ask = ask;
    this.#node = node;
    this.#now = now;
    this.#memory = this.#nothingRemembered(null);
  }

  cost(calls: Call[]): number {
    const { kept } = this.#memoryOfThisNode();
    const held = calls.filter((call) => kept.has(keyOf(call))).length;
    return calls.length - held + Math.ceil(held / KEPT_PER_CALL);
  }

  async answer(calls: Call[]): Promise<ReadAnswer[]> {
    const memory = this.#memoryOfThisNode();
    const missing: { key: string; call: Call }[] = [];
    let send = (_answers: ReturnType<Ask>): void => {};
    const sent = new Promise<Awaited<ReturnType<Ask>>>((resolve) => {
      send = resolve;
    });
    const keyed = calls.map((call) => ({ call, key: keyOf(call) }));
    const neverChanges = this.#neverChanging(keyed.filter(({ key }) => !memory.kept.has(key) && !memory.asking.has(key)).map(({ call }) => call));
    const answers = keyed.map(({ call, key }): ReadAnswer | Promise<ReadAnswer> => {
      const json = memory.kept.get(key);
      const known = json === null ? memory.asking.get(key) : { json };
      if (known) {
        this.#hits += 1;
        return known;
      }
      this.#misses += 1;
      const place = missing.push({ key, call }) - 1;
      const answer = sent.then((all) => all[place] ?? { error: NO_ANSWER });
      memory.asking.set(key, answer);
      return answer;
    });
    if (missing.length) {
      const asked = this.#ask(missing.map(({ call }) => call));
      send(asked);
      const settled = (all: Awaited<typeof asked>): void => missing.forEach(({ key, call }, i) => {
        const answer = all[i];
        memory.asking.delete(key);
        if (answer && "json" in answer && answer.json !== "null") memory.kept.keep(key, answer.json, neverChanges(call) ? Infinity : this.#now() + MOMENT_MS);
      });
      asked.then(settled, () => settled([]));
    }
    return Promise.all(answers);
  }

  async readAhead(): Promise<void> {
    const memory = this.#memoryOfThisNode();
    const until = this.#now() + READ_AHEAD_MS;
    const info = this.#info();
    const overview = await readOverview({
      ask: this.#ask,
      info,
      isKept: (call) => memory.kept.has(keyOf(call)),
      widthOfModel: async () => (memory.width ??= await this.#widthOf(info.model)),
      slotsRead: memory.lineSlots,
    });
    if (!overview || this.#memoryOfThisNode() !== memory) return;
    for (const { call, json } of overview.changing) memory.kept.keep(keyOf(call), json, until);
    for (const { call, json } of overview.blocks) memory.kept.keep(keyOf(call), json, Infinity);
    memory.lineSlots = overview.lineSlots;
    memory.readAheadAt = this.#now();
  }

  stats(): ReadsStats {
    const { kept, readAheadAt } = this.#memory;
    return {
      ready: readAheadAt !== null && this.#now() - readAheadAt < READ_AHEAD_MS,
      hits: this.#hits,
      misses: this.#misses,
      kept: kept.size,
      megabytes: Math.round(kept.characters / TENTH_OF_A_MB) / 10,
    };
  }

  #nothingRemembered(node: unknown): Memory {
    return { node, kept: new KeptAnswers(this.#now), asking: new Map(), lineSlots: null, readAheadAt: null, width: null };
  }

  #memoryOfThisNode(): Memory {
    const node = this.#node();
    if (node !== this.#memory.node) this.#memory = this.#nothingRemembered(node);
    return this.#memory;
  }

  #neverChanging(calls: Call[]): (call: Call) => boolean {
    const locked = new Set<unknown>();
    if (calls.some(([method]) => READ_ACCOUNTS.has(method))) {
      const { model, parts } = this.#info();
      for (const address of [model, ...(parts ?? [])]) locked.add(address);
    }
    return ([method, params]) => {
      if (!READ_ACCOUNTS.has(method)) return NEVER_CHANGE.has(method);
      const accounts = accountsAsked(params);
      return accounts.length > 0 && accounts.every((address) => locked.has(address));
    };
  }

  async #widthOf(model: string): Promise<number | null> {
    const [answer] = await this.answer([["getAccountInfo", [model, OVERVIEW.head]]]);
    if (!answer || !("json" in answer)) return null;
    const head = headOf((JSON.parse(answer.json) as { value?: Account } | null)?.value);
    return head && modelWidth(head);
  }
}
