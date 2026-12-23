import type { Holders } from "./holders.ts";
import { type Log, messageOf } from "./outside.ts";

const SILENT_MS = 30_000;

export type TakenBalance = { amount: bigint; slot: number | null; covered?: boolean };

export type Connection = {
  watch(wallet: string): unknown;
  unwatch?(wallet: string): void;
  read(wallet: string, minSlot: number | null): Promise<TakenBalance>;
  close(): void;
};

export type Handlers = {
  onSlot(slot: number | null): void;
  onBalance(wallet: string, amount: bigint, slot: number | null, covered?: boolean): void;
  onMiss(wallet: string): void;
  onClose(): void;
};

export type BalanceProvider = { name: string; open(handlers: Handlers): Promise<Connection> };

export type FeedStatus = { unknown: boolean; lastSlot: number; watched: number; providers: { name: string; up: boolean; quietMs: number | null }[] };

type Gate = Pick<Holders, "watchedWallets" | "trustFeed" | "readByAge" | "observe" | "setWatching" | "setUnknown" | "recheck">;

type Source = {
  provider: BalanceProvider;
  connection: Connection | null;
  handlers: Handlers | null;
  lastSlotAt: number;
  wasOpen: boolean;
  isOpening: boolean;
  toRead: Set<string>;
  asking: Set<string>;
  heard: Set<string>;
};

export class BalanceFeed {
  #sources: Source[];
  #holders: Gate;
  #now: () => number;
  #log: Log;
  #watched = new Set<string>();
  #subscribing = new Map<string, Promise<boolean>>();
  #lastSlot = 0;
  #state: "starting" | "told" | "unknown" = "starting";

  constructor({ providers, holders, now = Date.now, log = () => {} }: { providers: BalanceProvider[]; holders: Gate; now?: () => number; log?: Log }) {
    this.#sources = providers.map((provider) => ({ provider, connection: null, handlers: null, lastSlotAt: 0, wasOpen: false, isOpening: false, toRead: new Set(), asking: new Set(), heard: new Set() }));
    this.#holders = holders;
    this.#now = now;
    this.#log = log;
  }

  async start(): Promise<void> {
    const names = new Set(this.#sources.map((s) => s.provider.name));
    if (names.size < 2) throw new Error(`the gate needs two different Solana providers, and has ${names.size}`);
    for (const wallet of this.#holders.watchedWallets()) this.#watched.add(wallet);
    await Promise.all(this.#sources.map((s) => this.#open(s)));
    await this.#tellState();
  }

  watch(wallet: string): Promise<boolean> {
    const underWay = this.#subscribing.get(wallet);
    if (underWay) return underWay;
    if (this.#watched.has(wallet)) return Promise.resolve(this.#isHeard(wallet));
    this.#watched.add(wallet);
    const done = this.#subscribe(wallet).finally(() => this.#subscribing.delete(wallet));
    this.#subscribing.set(wallet, done);
    return done;
  }

  async #subscribe(wallet: string): Promise<boolean> {
    await Promise.all(this.#sources.map((s) => this.#listen(s, wallet)));
    return this.#isHeard(wallet);
  }

  async #listen(s: Source, wallet: string): Promise<boolean> {
    const { connection, heard, asking } = s;
    if (!connection) return false;
    asking.add(wallet);
    try {
      if (!(await connection.watch(wallet)) || s.connection !== connection) return false;
      heard.add(wallet);
      this.#holders.trustFeed(wallet);
      return true;
    } catch (e) {
      this.#log(`gate: ${s.provider.name} couldn't watch a wallet (${messageOf(e)})`);
      return false;
    } finally {
      asking.delete(wallet);
    }
  }

  #isHeard(wallet: string): boolean {
    return this.#sources.some((s) => s.connection && s.heard.has(wallet));
  }

  #isBeingAsked(wallet: string): boolean {
    return this.#subscribing.has(wallet) || this.#sources.some((s) => s.connection && s.asking.has(wallet));
  }

  #isAnyOpen(): boolean {
    return this.#sources.some((s) => s.connection);
  }

  #readUnheardByAge(): void {
    if (!this.#isAnyOpen()) return;
    for (const wallet of this.#watched) if (!this.#isBeingAsked(wallet) && !this.#isHeard(wallet)) this.#holders.readByAge(wallet);
  }

  async #listenToAll(s: Source): Promise<void> {
    const { connection } = s;
    await Promise.all(
      [...this.#watched].map(async (wallet) => {
        if ((await this.#listen(s, wallet)) && s.connection === connection) await this.#read(s, wallet);
      }),
    );
    this.#readUnheardByAge();
  }

  #sawSlot(slot: number | null): void {
    if (slot !== null && slot > this.#lastSlot) this.#lastSlot = slot;
  }

  #handlersFor(s: Source): Handlers {
    const mine: Handlers = {
      onSlot: (slot) => {
        if (s.handlers !== mine) return;
        s.lastSlotAt = this.#now();
        this.#sawSlot(slot);
      },
      onBalance: (wallet, amount, slot, covered) => {
        if (s.handlers !== mine) return;
        this.#sawSlot(slot);
        this.#holders.observe(wallet, amount, slot, covered);
      },
      onMiss: (wallet) => {
        if (s.handlers === mine) s.toRead.add(wallet);
      },
      onClose: () => {
        if (s.handlers !== mine) return;
        s.connection = null;
        this.#tellState().catch((e: unknown) => this.#log(`gate: ${messageOf(e)}`));
      },
    };
    return mine;
  }

  async #open(s: Source): Promise<void> {
    if (s.isOpening) return;
    s.isOpening = true;
    const handlers = this.#handlersFor(s);
    s.handlers = handlers;
    try {
      s.connection = await s.provider.open(handlers).finally(() => (s.isOpening = false));
      s.heard = new Set();
      s.asking = new Set();
      s.lastSlotAt = this.#now();
      this.#listenToAll(s).catch((e: unknown) => this.#log(`gate: ${messageOf(e)}`));
      if (s.wasOpen) for (const wallet of this.#watched) s.toRead.add(wallet);
      s.wasOpen = true;
      await this.#readWaiting(s);
    } catch (e) {
      s.connection = null;
      this.#log(`gate: ${s.provider.name} couldn't be opened (${messageOf(e)})`);
      this.#readUnheardByAge();
    }
  }

  async #readWaiting(s: Source): Promise<void> {
    const wallets = [...s.toRead];
    s.toRead.clear();
    await Promise.all(wallets.map((wallet) => this.#read(s, wallet)));
  }

  async #read(s: Source, wallet: string): Promise<void> {
    try {
      if (!s.connection) throw new Error("the connection is closed");
      const { amount, slot, covered } = await s.connection.read(wallet, this.#lastSlot || null);
      this.#sawSlot(slot);
      this.#holders.observe(wallet, amount, slot, covered);
    } catch (e) {
      s.toRead.add(wallet);
      this.#log(`gate: ${s.provider.name} couldn't read a wallet from block ${this.#lastSlot} (${messageOf(e)})`);
    }
  }

  async #tellState(): Promise<void> {
    const before = this.#state;
    this.#state = this.#isAnyOpen() ? "told" : "unknown";
    if (this.#state === before) return;
    if (this.#state === "unknown") {
      this.#holders.setWatching(false);
      this.#holders.setUnknown(true);
      this.#log("gate: neither Solana provider can be reached; wallets that were passing keep their access");
      return;
    }
    this.#holders.setWatching(true);
    if (before === "starting") return;
    this.#holders.setUnknown(false);
    await this.#holders.recheck();
  }

  async tick(): Promise<void> {
    this.#letGoOfUnused();
    for (const s of this.#sources) this.#dropIfSilent(s);
    await Promise.all(this.#sources.map((s) => (s.connection ? (s.toRead.size ? this.#readWaiting(s) : null) : this.#open(s))));
    await this.#tellState();
  }

  #letGoOfUnused(): void {
    const wanted = new Set(this.#holders.watchedWallets());
    for (const wallet of [...this.#watched]) {
      if (wanted.has(wallet)) continue;
      this.#watched.delete(wallet);
      this.#holders.readByAge(wallet);
      for (const s of this.#sources) {
        s.heard.delete(wallet);
        s.connection?.unwatch?.(wallet);
      }
    }
  }

  #dropIfSilent(s: Source): void {
    const quietMs = this.#now() - s.lastSlotAt;
    if (!s.connection || quietMs <= SILENT_MS) return;
    this.#log(`gate: ${s.provider.name} has told no block for ${Math.round(quietMs / 1000)} s; replacing the connection`);
    const silent = s.connection;
    s.connection = null;
    s.handlers = null;
    silent.close();
  }

  status(): FeedStatus {
    const now = this.#now();
    const providers = this.#sources.map((s) => ({ name: s.provider.name, up: s.connection !== null, quietMs: s.connection ? now - s.lastSlotAt : null }));
    return { unknown: this.#state === "unknown", lastSlot: this.#lastSlot, watched: this.#watched.size, providers };
  }
}
