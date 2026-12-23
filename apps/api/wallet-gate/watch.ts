import { PublicKey } from "@solana/web3.js";
import { type Holders, type Log, tokenBalanceAt } from "./holders.ts";
import { fieldOf, messageOf } from "./outside.ts";

const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export type Read = { amount: bigint; slot: number | null; covered?: boolean };

export type Connection = {
  watch(wallet: string): unknown;
  unwatch?(wallet: string): void;
  read(wallet: string, minSlot: number | null): Promise<Read>;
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
  p: BalanceProvider;
  conn: Connection | null;
  handlers: Handlers | null;
  up: boolean;
  lastSlotAt: number;
  opened: number;
  owed: Set<string>;
  opening: boolean;
  asking: Set<string>;
  heard: Set<string>;
};

export class BalanceFeed {
  providers: Source[];
  holders: Gate;
  now: () => number;
  staleMs: number;
  log: Log;
  watched = new Set<string>();
  subscribing = new Map<string, Promise<boolean>>();
  lastSlot = 0;
  unknown = false;
  started = false;

  constructor({ providers, holders, now = Date.now, staleMs = 30_000, log = () => {} }: { providers: BalanceProvider[]; holders: Gate; now?: () => number; staleMs?: number; log?: Log }) {
    this.providers = providers.map((p) => ({ p, conn: null, handlers: null, up: false, lastSlotAt: 0, opened: 0, owed: new Set(), opening: false, asking: new Set(), heard: new Set() }));
    this.holders = holders;
    this.now = now;
    this.staleMs = staleMs;
    this.log = log;
  }

  async start(): Promise<void> {
    const names = new Set(this.providers.map((s) => s.p.name));
    if (names.size < 2) throw new Error(`the gate needs two different Solana providers, and has ${names.size}`);
    for (const wallet of this.holders.watchedWallets()) this.watched.add(wallet);
    await Promise.all(this.providers.map((s) => this.connect(s)));
    await this.judge();
  }

  watch(wallet: string): Promise<boolean> {
    const underWay = this.subscribing.get(wallet);
    if (underWay) return underWay;
    if (this.watched.has(wallet)) return Promise.resolve(this.isHeard(wallet));
    this.watched.add(wallet);
    const done = this.subscribe(wallet).finally(() => this.subscribing.delete(wallet));
    this.subscribing.set(wallet, done);
    return done;
  }

  async subscribe(wallet: string): Promise<boolean> {
    await Promise.all(this.providers.map((s) => this.listen(s, wallet)));
    return this.isHeard(wallet);
  }

  async listen(s: Source, wallet: string): Promise<boolean> {
    const { conn, heard, asking } = s;
    if (!conn) return false;
    asking.add(wallet);
    try {
      if (!(await conn.watch(wallet)) || s.conn !== conn) return false;
      heard.add(wallet);
      this.holders.trustFeed(wallet);
      return true;
    } catch (e) {
      this.log(`gate: ${s.p.name} couldn't watch a wallet (${messageOf(e)})`);
      return false;
    } finally {
      asking.delete(wallet);
    }
  }

  isHeard(wallet: string): boolean {
    return this.providers.some((s) => s.conn && s.heard.has(wallet));
  }

  isBeingAsked(wallet: string): boolean {
    return this.subscribing.has(wallet) || this.providers.some((s) => s.conn && s.asking.has(wallet));
  }

  readUnheardByAge(): void {
    if (!this.providers.some((s) => s.up)) return;
    for (const wallet of this.watched) if (!this.isBeingAsked(wallet) && !this.isHeard(wallet)) this.holders.readByAge(wallet);
  }

  async listenAgain(s: Source): Promise<void> {
    const { conn } = s;
    await Promise.all(
      [...this.watched].map(async (wallet) => {
        if ((await this.listen(s, wallet)) && s.conn === conn) await this.readNow(s, wallet);
      }),
    );
    this.readUnheardByAge();
  }

  sawSlot(slot: number | null): void {
    if (slot !== null && slot > this.lastSlot) this.lastSlot = slot;
  }

  handlersOf(s: Source): Handlers {
    const mine: Handlers = {
      onSlot: (slot) => {
        if (s.handlers !== mine) return;
        s.lastSlotAt = this.now();
        this.sawSlot(slot);
      },
      onBalance: (wallet, amount, slot, covered) => {
        if (s.handlers !== mine) return;
        this.sawSlot(slot);
        this.holders.observe(wallet, amount, slot, covered);
      },
      onMiss: (wallet) => {
        if (s.handlers === mine) s.owed.add(wallet);
      },
      onClose: () => {
        if (s.handlers !== mine) return;
        s.conn = null;
        s.up = false;
        this.judge().catch((e: unknown) => this.log(`gate: ${messageOf(e)}`));
      },
    };
    return mine;
  }

  async connect(s: Source): Promise<void> {
    if (s.opening) return;
    s.opening = true;
    const handlers = this.handlersOf(s);
    s.handlers = handlers;
    try {
      const conn = await s.p.open(handlers).finally(() => (s.opening = false));
      s.conn = conn;
      s.heard = new Set();
      s.asking = new Set();
      s.up = true;
      s.lastSlotAt = this.now();
      const again = s.opened > 0;
      s.opened += 1;
      this.listenAgain(s).catch((e: unknown) => this.log(`gate: ${messageOf(e)}`));
      if (again) for (const wallet of this.watched) s.owed.add(wallet);
      await this.settle(s);
    } catch (e) {
      s.conn = null;
      s.up = false;
      this.log(`gate: ${s.p.name} couldn't be opened (${messageOf(e)})`);
      this.readUnheardByAge();
    }
  }

  async settle(s: Source): Promise<void> {
    const owed = [...s.owed];
    s.owed.clear();
    await Promise.all(owed.map((wallet) => this.readNow(s, wallet)));
  }

  async readNow(s: Source, wallet: string): Promise<void> {
    try {
      if (!s.conn) throw new Error("the connection is closed");
      const { amount, slot, covered } = await s.conn.read(wallet, this.lastSlot || null);
      this.sawSlot(slot);
      this.holders.observe(wallet, amount, slot, covered);
    } catch (e) {
      s.owed.add(wallet);
      this.log(`gate: ${s.p.name} couldn't read a wallet from block ${this.lastSlot} (${messageOf(e)})`);
    }
  }

  async judge(): Promise<void> {
    const anyUp = this.providers.some((s) => s.up);
    if (!anyUp && !this.unknown) {
      this.unknown = true;
      this.holders.setWatching(false);
      this.holders.setUnknown(true);
      this.log("gate: neither Solana provider can be reached; wallets that were passing keep their access");
    } else if (anyUp && (this.unknown || !this.started)) {
      const wasUnknown = this.unknown;
      this.unknown = false;
      this.started = true;
      this.holders.setWatching(true);
      if (wasUnknown) {
        this.holders.setUnknown(false);
        await this.holders.recheck();
      }
    }
  }

  async tick(): Promise<void> {
    const wanted = new Set(this.holders.watchedWallets());
    for (const wallet of [...this.watched]) {
      if (wanted.has(wallet)) continue;
      this.watched.delete(wallet);
      this.holders.readByAge(wallet);
      for (const s of this.providers) {
        s.heard.delete(wallet);
        s.conn?.unwatch?.(wallet);
      }
    }
    const now = this.now();
    for (const s of this.providers) {
      if (s.conn && now - s.lastSlotAt > this.staleMs) {
        this.log(`gate: ${s.p.name} has told no block for ${Math.round((now - s.lastSlotAt) / 1000)} s; replacing the connection`);
        const old = s.conn;
        s.conn = null;
        s.up = false;
        s.handlers = null;
        old.close();
      }
    }
    await Promise.all(this.providers.map((s) => (s.conn ? (s.owed.size ? this.settle(s) : null) : this.connect(s))));
    await this.judge();
  }

  status(): FeedStatus {
    const now = this.now();
    return { unknown: this.unknown, lastSlot: this.lastSlot, watched: this.watched.size, providers: this.providers.map((s) => ({ name: s.p.name, up: s.up, quietMs: s.up ? now - s.lastSlotAt : null })) };
  }
}

const ataOf = (wallet: string, mint: string, program: string): string => PublicKey.findProgramAddressSync([new PublicKey(wallet).toBuffer(), new PublicKey(program).toBuffer(), new PublicKey(mint).toBuffer()], ATA_PROGRAM)[0].toBase58();

type Socket = Pick<WebSocket, "send" | "close" | "onopen" | "onmessage" | "onclose" | "onerror">;

export type SocketSettings = {
  name: string;
  rpc: string;
  ws: string;
  mint: string;
  WebSocketImpl?: new (url: string) => Socket;
  fetch?: typeof globalThis.fetch;
  openMs?: number;
  retryMs?: number;
  answerMs?: number;
};

function parsed(text: unknown): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}

export function wsProvider({ name, rpc, ws, mint, WebSocketImpl = globalThis.WebSocket, fetch = globalThis.fetch, openMs = 10_000, retryMs = 500, answerMs = 5000 }: SocketSettings): BalanceProvider {
  return {
    name,
    open(handlers) {
      return new Promise((resolve, reject) => {
        const socket = new WebSocketImpl(ws);
        let id = 0;
        let opened = false;
        const waiting = new Map<number, (answer: unknown) => void>();
        const accounts = new Map<number, string>();
        const byWallet = new Map<string, number[]>();
        const request = (method: string, params: unknown[]): Promise<unknown> =>
          new Promise((done) => {
            id += 1;
            const mine = id;
            const timer = setTimeout(() => {
              waiting.delete(mine);
              done(null);
            }, answerMs);
            timer.unref();
            waiting.set(mine, (m) => {
              clearTimeout(timer);
              done(m);
            });
            socket.send(JSON.stringify({ jsonrpc: "2.0", id: mine, method, params }));
          });
        const subscribe = async (wallet: string, program: string): Promise<boolean> => {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const subscription = fieldOf(await request("accountSubscribe", [ataOf(wallet, mint, program), { encoding: "jsonParsed", commitment: "confirmed" }]), "result");
            if (typeof subscription === "number") {
              accounts.set(subscription, wallet);
              byWallet.set(wallet, [...(byWallet.get(wallet) || []), subscription]);
              return true;
            }
            await new Promise((r) => setTimeout(r, retryMs));
          }
          return false;
        };
        const read = async (wallet: string, minSlot: number | null): Promise<Required<Read>> => {
          const { amount, slot, accounts: held } = await tokenBalanceAt(rpc, wallet, mint, { fetch, minSlot });
          return { amount, slot, covered: coveredBy(wallet, mint, held) };
        };
        const timer = setTimeout(() => {
          if (!opened) {
            socket.close();
            reject(new Error("no answer"));
          }
        }, openMs);
        socket.onopen = () => {
          opened = true;
          clearTimeout(timer);
          request("slotSubscribe", []);
          resolve({
            async watch(wallet) {
              const done = await Promise.all(TOKEN_PROGRAMS.map((program) => subscribe(wallet, program)));
              return done.every(Boolean);
            },
            unwatch(wallet) {
              for (const sub of byWallet.get(wallet) || []) {
                accounts.delete(sub);
                request("accountUnsubscribe", [sub]);
              }
              byWallet.delete(wallet);
            },
            read,
            close: () => socket.close(),
          });
        };
        socket.onmessage = (event) => {
          const m = parsed(event.data);
          const answered = fieldOf(m, "id");
          const waits = typeof answered === "number" ? waiting.get(answered) : undefined;
          const method = fieldOf(m, "method");
          const params = fieldOf(m, "params");
          const result = fieldOf(params, "result");
          if (typeof answered === "number" && waits) {
            waiting.delete(answered);
            waits(m);
          } else if (method === "slotNotification" && result) {
            const slot = fieldOf(result, "slot");
            handlers.onSlot(typeof slot === "number" ? slot : null);
          } else if (method === "accountNotification" && params) {
            const subscription = fieldOf(params, "subscription");
            const wallet = typeof subscription === "number" ? accounts.get(subscription) : undefined;
            const told = fieldOf(fieldOf(result, "context"), "slot");
            const slot = typeof told === "number" ? told : null;
            if (!wallet) return;
            read(wallet, Number.isInteger(slot) ? slot : null).then(
              ({ amount, slot: at, covered }) => handlers.onBalance(wallet, amount, at === null ? slot : at, covered),
              () => handlers.onMiss(wallet),
            );
          }
        };
        socket.onclose = () => {
          clearTimeout(timer);
          if (opened) handlers.onClose();
          else reject(new Error("closed"));
        };
        socket.onerror = () => {
          if (!opened) {
            clearTimeout(timer);
            reject(new Error("couldn't connect"));
          }
        };
      });
    },
  };
}

export function coveredBy(wallet: string, mint: string, accounts: string[]): boolean {
  const watched = new Set(TOKEN_PROGRAMS.map((program) => ataOf(wallet, mint, program)));
  return accounts.every((a) => watched.has(a));
}
