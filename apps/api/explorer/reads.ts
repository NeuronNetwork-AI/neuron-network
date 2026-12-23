export const MOMENT_MS = 1_000;
export const HOLD_MS = 10_000;
export const KEEP_BYTES = 24 * 1024 * 1024;
const WARM_EVERY_MS = 2_000;
const KEEP_EACH = 2 * 1024 * 1024;
const BATCH = 25;

export type Call = [method: string, params: unknown];
export type NodeCall = { jsonrpc: "2.0"; id: number; method: string; params: unknown };
export type NodeAnswer = { id: unknown; result?: unknown; error?: unknown };
export type ReadAnswer = { json: string } | { error: unknown };
export type ChainInfo = { model: string; parts?: string[]; cast: { session: string }[]; turns: { slots?: [number, number] }[]; lane?: unknown };
export type ReadsStats = { ready: boolean; hits: number; misses: number; kept: number; megabytes: number };
export type ReadsParts = {
  ask: (calls: NodeCall[]) => Promise<(NodeAnswer | undefined)[]>;
  node: () => unknown;
  info: () => ChainInfo;
  now?: () => number;
};

type Missing = { method: string; params: unknown; key: string; on: Promise<ReadAnswer>; resolve: (answer: ReadAnswer) => void; reject: (reason: unknown) => void };
type Heads = { value?: { data?: string[] }[] } | null;

export const OVERVIEW = {
  blocks: 60,
  slot: { commitment: "confirmed" },
  head: { encoding: "base64", dataSlice: { offset: 0, length: 96 + 32 * 63 + 64 } },
  owner: { encoding: "base64", dataSlice: { offset: 0, length: 32 } },
  newest: { limit: 1 },
  light: { transactionDetails: "signatures", rewards: false, maxSupportedTransactionVersion: 1 },
  full: { encoding: "json", transactionDetails: "full", rewards: false, maxSupportedTransactionVersion: 1 },
};
const align8 = (n: number): number => (n + 7) & ~7;

const ROUNDED = `"rentEpoch":${JSON.stringify(Number(2n ** 64n - 1n))}`;
const WHOLE = `"rentEpoch":${2n ** 64n - 1n}`;

const jsonOf = (answer: ReadAnswer | undefined): string | undefined => (answer && "json" in answer ? answer.json : undefined);

export class Reads {
  ask: ReadsParts["ask"];
  nodeOf: () => unknown;
  info: () => ChainInfo;
  now: () => number;
  node: unknown = null;
  hits = 0;
  misses = 0;
  kept = new Map<string, { json: string; until: number }>();
  bytes = 0;
  asking = new Map<string, Promise<ReadAnswer>>();
  turn: string | null = null;
  warmedAt = 0;
  width: number | null = null;
  timer: NodeJS.Timeout | undefined;

  constructor({ ask, node, info, now = Date.now }: ReadsParts) {
    this.ask = ask;
    this.nodeOf = node;
    this.info = info;
    this.now = now;
  }
  clear(): void {
    this.kept = new Map();
    this.bytes = 0;
    this.asking = new Map();
    this.turn = null;
    this.warmedAt = 0;
    this.width = null;
  }
  check(): void {
    const node = this.nodeOf();
    if (node === this.node) return;
    this.node = node;
    this.clear();
  }

  static key(method: string, params?: unknown): string {
    return `${method} ${JSON.stringify(params ?? [])}`;
  }
  lasting(method: string, params: unknown): boolean {
    if (method === "getBlock" || method === "getTransaction" || method === "getGenesisHash") return true;
    if (method !== "getAccountInfo" && method !== "getMultipleAccounts") return false;
    const info = this.info();
    const locked = new Set<unknown>([info.model, ...(info.parts || [])]);
    const asked: unknown = (params as { 0?: unknown } | null | undefined)?.[0];
    const of: unknown[] = Array.isArray(asked) ? asked : [asked ?? []].flat();
    return of.length > 0 && of.every((a) => locked.has(a));
  }
  get(key: string): string | null {
    const e = this.kept.get(key);
    if (!e) return null;
    if (e.until <= this.now()) {
      this.drop(key);
      return null;
    }
    this.kept.delete(key);
    this.kept.set(key, e);
    return e.json;
  }
  cost(calls: Call[]): number {
    this.check();
    const held = calls.filter(([method, params]) => {
      const e = this.kept.get(Reads.key(method, params));
      return e && e.until > this.now();
    }).length;
    return calls.length - held + Math.ceil(held / 5);
  }
  drop(key: string): void {
    const e = this.kept.get(key);
    if (!e) return;
    this.kept.delete(key);
    this.bytes -= key.length + e.json.length;
  }
  put(key: string, json: string, until: number): void {
    this.drop(key);
    if (key.length + json.length > KEEP_EACH) return;
    this.kept.set(key, { json, until });
    this.bytes += key.length + json.length;
    for (const k of this.kept.keys()) {
      if (this.bytes <= KEEP_BYTES) break;
      this.drop(k);
    }
  }

  async fetch(calls: Call[]): Promise<ReadAnswer[]> {
    const got = await this.ask(calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params })));
    return calls.map((_, i) => {
      const r = got[i];
      if (!r) return { error: { code: -32603, message: "No answer" } };
      return r.error ? { error: r.error } : { json: JSON.stringify(r.result ?? null).replaceAll(ROUNDED, WHOLE) };
    });
  }

  async answer(calls: Call[]): Promise<ReadAnswer[]> {
    this.check();
    const node = this.node;
    const missing: Missing[] = [];
    const out = calls.map(([method, params]): ReadAnswer | Promise<ReadAnswer> => {
      const key = Reads.key(method, params);
      const json = this.get(key);
      if (json !== null) {
        this.hits += 1;
        return { json };
      }
      const asked = this.asking.get(key);
      if (asked) {
        this.hits += 1;
        return asked;
      }
      this.misses += 1;
      let settle: Pick<Missing, "resolve" | "reject"> = { resolve: () => {}, reject: () => {} };
      const on = new Promise<ReadAnswer>((resolve, reject) => {
        settle = { resolve, reject };
      });
      on.catch(() => {});
      this.asking.set(key, on);
      missing.push({ method, params, key, on, ...settle });
      return on;
    });
    if (missing.length) {
      this.fetch(missing.map((m) => [m.method, m.params])).then(
        (got) => missing.forEach((m, i) => {
          const r = got[i] as ReadAnswer;
          const json = jsonOf(r);
          if (this.node === node && json && json !== "null") this.put(m.key, json, this.lasting(m.method, m.params) ? Infinity : this.now() + MOMENT_MS);
          m.resolve(r);
        }),
        (e: unknown) => missing.forEach((m) => m.reject(e))
      ).finally(() => missing.forEach((m) => {
        if (this.asking.get(m.key) === m.on) this.asking.delete(m.key);
      }));
    }
    return Promise.all(out);
  }

  async warm(): Promise<void> {
    this.check();
    const node = this.node;
    const until = this.now() + HOLD_MS;
    const info = this.info();
    const sessions = info.cast.map((c) => c.session);
    const ready: [key: string, json: string, until: number][] = [];
    const read = async (calls: Call[], until: number): Promise<string[]> => {
      const some: Promise<ReadAnswer[]>[] = [];
      for (let i = 0; i < calls.length; i += BATCH) some.push(this.fetch(calls.slice(i, i + BATCH)));
      const got = (await Promise.all(some)).flat();
      if (this.node !== node || this.nodeOf() !== node) throw new Error("the node restarted");
      calls.forEach((call, i) => {
        const json = jsonOf(got[i]);
        if (json && json !== "null") ready.push([Reads.key(...call), json, until]);
      });
      return got.map((r) => jsonOf(r) ?? "null");
    };
    const blocks = async (a: number, b: number, how: object): Promise<boolean> => {
      const calls: Call[] = [];
      for (let s = a; s <= b; s++) if (!this.kept.has(Reads.key("getBlock", [s, how]))) calls.push(["getBlock", [s, how]]);
      return (await read(calls, Infinity)).every((json) => json !== "null");
    };
    const [slot, heads] = (await read([
      ["getSlot", [OVERVIEW.slot]],
      ["getMultipleAccounts", [sessions, OVERVIEW.head]],
      ...[...new Set(sessions)].map((s): Call => ["getSignaturesForAddress", [s, OVERVIEW.newest]]),
      ["getAccountInfo", [sessions[0], OVERVIEW.owner]],
    ], until)).slice(0, 2).map((json) => JSON.parse(json)) as [number | null, Heads];
    if (slot === null) return;
    const from = Math.max(0, slot - OVERVIEW.blocks + 1);
    const text = await this.textOf(info, sessions, heads);
    const last = info.turns[0];
    const slots = last && last.slots && !info.lane ? last.slots : null;
    const turn = slots ? `${slots}` : null;
    const [, , line] = await Promise.all([
      read([["getBlocks", [from, slot]], ...(text ? [text] : [])], until),
      blocks(from, slot, OVERVIEW.light),
      slots && turn !== this.turn ? blocks(...slots, OVERVIEW.full) : false,
    ]);
    if (line) this.turn = turn;
    for (const r of ready) this.put(...r);
    this.warmedAt = this.now();
  }
  async textOf(info: ChainInfo, sessions: string[], heads: Heads): Promise<Call | null> {
    const raw = heads?.value?.[0]?.data?.[0];
    if (!raw || info.lane || new Set(sessions).size > 1) return null;
    if (!this.width) {
      const [r] = await this.answer([["getAccountInfo", [info.model, OVERVIEW.head]]]);
      const json = jsonOf(r);
      const model = json && Buffer.from(JSON.parse(json).value.data[0], "base64");
      if (!model) return null;
      this.width = model.readUInt32LE(96 + 32 * (Math.max(1, model.readUInt32LE(12)) - 1) + 4);
    }
    const head = Buffer.from(raw, "base64");
    if (head.length < 64) return null;
    return ["getAccountInfo", [sessions[0], { encoding: "base64", dataSlice: { offset: 32 + align8(96 + this.width * 4), length: head.readUInt32LE(32 + 16) * 2 } }]];
  }

  start(every = WARM_EVERY_MS): this {
    const round = async (): Promise<void> => {
      await this.warm().catch(() => {});
      this.timer = setTimeout(round, every);
      this.timer.unref();
    };
    void round();
    return this;
  }
  stats(): ReadsStats {
    return { ready: this.warmedAt ? this.now() - this.warmedAt < HOLD_MS : false, hits: this.hits, misses: this.misses, kept: this.kept.size, megabytes: Math.round(this.bytes / 104857.6) / 10 };
  }
}
