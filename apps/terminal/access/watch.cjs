// Keeps the wallet gate (holders.cjs) told of NEURON balances as they change, so a wallet that
// sells below the rule loses gated access at once and nothing is polled.
//
// Wallets are watched through two independent Solana providers at once (a Helius and a Solana
// Tracker connection, say), each over a websocket. A provider tells a wallet's balance with the
// block it was read at; the gate keeps the newest block's. No one connection is relied on:
//   - a provider that goes down is opened again, and its wallets are read again from the last
//     block seen (`minContextSlot`), so a change made while it was down is caught;
//   - a connection that stays open but stops sending is found because Solana's block count
//     stops moving on it, and it is replaced;
//   - with neither provider reachable the gate is told Solana is unknown, which keeps every
//     wallet that was passing, and when one is back every wallet is read again.
"use strict";

const { PublicKey } = require("@solana/web3.js");
const { tokenBalanceAt } = require("./holders.cjs");

const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

class BalanceFeed {
  /**
   * `providers`: two or more { name, open(handlers) } (wsProvider makes one). `open` resolves
   * to a connection { watch(wallet), unwatch?(wallet), read(wallet, minSlot), close() } and
   * tells `handlers` { onSlot(slot), onBalance(wallet, amount, slot, covered), onMiss(wallet),
   * onClose() }. `holders` is the gate (holders.cjs). A connection that has told no block for
   * `staleMs` is replaced. `tick()` is called every few seconds.
   */
  constructor({ providers, holders, now = Date.now, staleMs = 30_000, log = () => {} }) {
    this.providers = providers.map((p) => ({ p, conn: null, up: false, lastSlotAt: 0, opened: 0, owed: new Set(), opening: false, asking: new Set(), heard: new Set() }));
    this.holders = holders;
    this.now = now;
    this.staleMs = staleMs;
    this.log = log;
    this.watched = new Set();
    this.subscribing = new Map(); // wallet -> the subscription under way, shared by every caller
    this.lastSlot = 0;
    this.unknown = false;
  }

  async start() {
    const names = new Set(this.providers.map((s) => s.p.name));
    if (names.size < 2) throw new Error(`the gate needs two different Solana providers, and has ${names.size}`);
    for (const wallet of this.holders.watchedWallets()) this.watched.add(wallet);
    await Promise.all(this.providers.map((s) => this.connect(s)));
    await this.judge();
  }

  /** Starts watching `wallet`; resolves to whether at least one provider confirmed the subscription. */
  watch(wallet) {
    if (this.subscribing.has(wallet)) return this.subscribing.get(wallet);
    if (this.watched.has(wallet)) return Promise.resolve(this.isHeard(wallet));
    this.watched.add(wallet);
    const done = this.subscribe(wallet).finally(() => this.subscribing.delete(wallet));
    this.subscribing.set(wallet, done);
    return done;
  }

  async subscribe(wallet) {
    await Promise.all(this.providers.map((s) => this.listen(s, wallet)));
    return this.isHeard(wallet);
  }

  async listen(s, wallet) {
    const { conn, heard, asking } = s;
    if (!conn) return false;
    asking.add(wallet);
    try {
      if (!(await conn.watch(wallet)) || s.conn !== conn) return false;
      heard.add(wallet);
      this.holders.trustFeed(wallet);
      return true;
    } catch (e) {
      this.log(`gate: ${s.p.name} couldn't watch a wallet (${e.message})`);
      return false;
    } finally {
      asking.delete(wallet);
    }
  }

  /** Whether a connection that is open now confirmed that it watches `wallet`. */
  isHeard(wallet) {
    return this.providers.some((s) => s.conn && s.heard.has(wallet));
  }

  isBeingAsked(wallet) {
    return this.subscribing.has(wallet) || this.providers.some((s) => s.conn && s.asking.has(wallet));
  }

  readUnheardByAge() {
    if (!this.providers.some((s) => s.up)) return;
    for (const wallet of this.watched) if (!this.isBeingAsked(wallet) && !this.isHeard(wallet)) this.holders.readByAge(wallet);
  }

  /** Watches every wallet on a new connection, and reads each once that is confirmed, so no change falls in between. */
  async listenAgain(s) {
    const { conn } = s;
    await Promise.all(
      [...this.watched].map(async (wallet) => {
        if ((await this.listen(s, wallet)) && s.conn === conn) await this.readNow(s, wallet);
      }),
    );
    this.readUnheardByAge();
  }

  handlersOf(s) {
    const mine = {
      onSlot: (slot) => {
        if (s.handlers !== mine) return;
        s.lastSlotAt = this.now();
        if (slot > this.lastSlot) this.lastSlot = slot;
      },
      onBalance: (wallet, amount, slot, covered) => {
        if (s.handlers !== mine) return;
        if (slot > this.lastSlot) this.lastSlot = slot;
        this.holders.observe(wallet, amount, slot, covered);
      },
      onMiss: (wallet) => {
        if (s.handlers === mine) s.owed.add(wallet);
      },
      onClose: () => {
        if (s.handlers !== mine) return;
        s.conn = null;
        s.up = false;
        this.judge().catch((e) => this.log(`gate: ${e.message}`));
      },
    };
    return mine;
  }

  async connect(s) {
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
      this.listenAgain(s).catch((e) => this.log(`gate: ${e.message}`));
      if (again) for (const wallet of this.watched) s.owed.add(wallet);
      await this.settle(s);
    } catch (e) {
      s.conn = null;
      s.up = false;
      this.log(`gate: ${s.p.name} couldn't be opened (${e.message})`);
      this.readUnheardByAge();
    }
  }

  async settle(s) {
    const owed = [...s.owed];
    s.owed.clear();
    await Promise.all(owed.map((wallet) => this.readNow(s, wallet)));
  }

  async readNow(s, wallet) {
    try {
      const { amount, slot, covered } = await s.conn.read(wallet, this.lastSlot || null);
      if (slot > this.lastSlot) this.lastSlot = slot;
      this.holders.observe(wallet, amount, slot, covered);
    } catch (e) {
      s.owed.add(wallet);
      this.log(`gate: ${s.p.name} couldn't read a wallet from block ${this.lastSlot} (${e.message})`);
    }
  }

  async judge() {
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

  /** Every few seconds: replaces a silent or closed connection, retries what couldn't be read, lets go of wallets nobody has a pass for. */
  async tick() {
    const wanted = new Set(this.holders.watchedWallets());
    for (const wallet of [...this.watched]) {
      if (wanted.has(wallet)) continue;
      this.watched.delete(wallet);
      this.holders.readByAge(wallet);
      for (const s of this.providers) {
        s.heard.delete(wallet);
        if (s.conn && s.conn.unwatch) s.conn.unwatch(wallet);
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

  status() {
    const now = this.now();
    return { unknown: this.unknown, lastSlot: this.lastSlot, watched: this.watched.size, providers: this.providers.map((s) => ({ name: s.p.name, up: s.up, quietMs: s.up ? now - s.lastSlotAt : null })) };
  }
}

const ataOf = (wallet, mint, program) => PublicKey.findProgramAddressSync([new PublicKey(wallet).toBuffer(), new PublicKey(program).toBuffer(), new PublicKey(mint).toBuffer()], ATA_PROGRAM)[0].toBase58();

/**
 * A provider over Solana's websocket at `ws` and RPC at `rpc`: it counts blocks, and watches a
 * wallet's NEURON token accounts (the token program's and Token-2022's), reading the balance
 * again at the block a change came in. Its address and key are the service's settings.
 */
function wsProvider({ name, rpc, ws, mint, WebSocketImpl = globalThis.WebSocket, fetch = globalThis.fetch, openMs = 10_000, retryMs = 500, answerMs = 5000 }) {
  return {
    name,
    open(handlers) {
      return new Promise((resolve, reject) => {
        const socket = new WebSocketImpl(ws);
        let id = 0;
        let opened = false;
        const waiting = new Map();
        const accounts = new Map();
        const byWallet = new Map();
        const request = (method, params) =>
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
        const subscribe = async (wallet, program) => {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const m = await request("accountSubscribe", [ataOf(wallet, mint, program), { encoding: "jsonParsed", commitment: "confirmed" }]);
            if (m && typeof m.result === "number") {
              accounts.set(m.result, wallet);
              byWallet.set(wallet, [...(byWallet.get(wallet) || []), m.result]);
              return true;
            }
            await new Promise((r) => setTimeout(r, retryMs));
          }
          return false;
        };
        const read = async (wallet, minSlot) => {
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
          let m;
          try {
            m = JSON.parse(event.data);
          } catch (e) {
            return;
          }
          if (m.id !== undefined && waiting.has(m.id)) {
            const answer = waiting.get(m.id);
            waiting.delete(m.id);
            answer(m);
          } else if (m.method === "slotNotification" && m.params && m.params.result) {
            handlers.onSlot(m.params.result.slot);
          } else if (m.method === "accountNotification" && m.params) {
            const wallet = accounts.get(m.params.subscription);
            const slot = m.params.result && m.params.result.context && m.params.result.context.slot;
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

/** Whether every token account in `accounts` is one the feed watches for `wallet` (its associated accounts). */
function coveredBy(wallet, mint, accounts) {
  const watched = new Set(TOKEN_PROGRAMS.map((program) => ataOf(wallet, mint, program)));
  return accounts.every((a) => watched.has(a));
}

module.exports = { BalanceFeed, wsProvider, coveredBy };
