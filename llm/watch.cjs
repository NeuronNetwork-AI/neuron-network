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
   * tells `handlers` { onSlot(slot), onBalance(wallet, amount, slot), onMiss(wallet),
   * onClose() }. `holders` is the gate (holders.cjs). A connection that has told no block for
   * `staleMs` is replaced. `tick()` is called every few seconds.
   */
  constructor({ providers, holders, now = Date.now, staleMs = 30_000, log = () => {} }) {
    this.providers = providers.map((p) => ({ p, conn: null, up: false, lastSlotAt: 0, opened: 0, owed: new Set() }));
    this.holders = holders;
    this.now = now;
    this.staleMs = staleMs;
    this.log = log;
    this.watched = new Set();
    this.lastSlot = 0;
    this.unknown = false;
  }

  async start() {
    const names = new Set(this.providers.map((s) => s.p.name));
    if (names.size < 2) throw new Error(`the gate needs two different Solana providers, and has ${names.size}`);
    await Promise.all(this.providers.map((s) => this.connect(s)));
    await this.judge();
  }

  watch(wallet) {
    if (this.watched.has(wallet)) return;
    this.watched.add(wallet);
    for (const s of this.providers) if (s.conn) s.conn.watch(wallet);
  }

  handlersOf(s) {
    const mine = {
      onSlot: (slot) => {
        if (s.handlers !== mine) return;
        s.lastSlotAt = this.now();
        if (slot > this.lastSlot) this.lastSlot = slot;
      },
      onBalance: (wallet, amount, slot) => {
        if (s.handlers !== mine) return;
        if (slot > this.lastSlot) this.lastSlot = slot;
        this.holders.observe(wallet, amount, slot);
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
    const handlers = this.handlersOf(s);
    s.handlers = handlers;
    try {
      const conn = await s.p.open(handlers);
      s.conn = conn;
      s.up = true;
      s.lastSlotAt = this.now();
      const again = s.opened > 0;
      s.opened += 1;
      for (const wallet of this.watched) conn.watch(wallet);
      if (again) for (const wallet of this.watched) s.owed.add(wallet);
      await this.settle(s);
    } catch (e) {
      s.conn = null;
      s.up = false;
      this.log(`gate: ${s.p.name} couldn't be opened (${e.message})`);
    }
  }

  async settle(s) {
    const owed = [...s.owed];
    s.owed.clear();
    await Promise.all(
      owed.map(async (wallet) => {
        try {
          const { amount, slot } = await s.conn.read(wallet, this.lastSlot || null);
          if (slot > this.lastSlot) this.lastSlot = slot;
          this.holders.observe(wallet, amount, slot);
        } catch (e) {
          s.owed.add(wallet);
          this.log(`gate: ${s.p.name} couldn't read a wallet from block ${this.lastSlot} (${e.message})`);
        }
      }),
    );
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
      for (const s of this.providers) if (s.conn && s.conn.unwatch) s.conn.unwatch(wallet);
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
function wsProvider({ name, rpc, ws, mint, WebSocketImpl = globalThis.WebSocket, fetch = globalThis.fetch, openMs = 10_000 }) {
  return {
    name,
    open(handlers) {
      return new Promise((resolve, reject) => {
        const socket = new WebSocketImpl(ws);
        let id = 0;
        let opened = false;
        const asked = new Map();
        const accounts = new Map();
        const send = (method, params, wallet) => {
          id += 1;
          asked.set(id, wallet);
          socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
        };
        const read = (wallet, minSlot) => tokenBalanceAt(rpc, wallet, mint, { fetch, minSlot });
        const timer = setTimeout(() => {
          if (!opened) {
            socket.close();
            reject(new Error("no answer"));
          }
        }, openMs);
        socket.onopen = () => {
          opened = true;
          clearTimeout(timer);
          send("slotSubscribe", []);
          resolve({
            watch(wallet) {
              for (const program of TOKEN_PROGRAMS) send("accountSubscribe", [ataOf(wallet, mint, program), { encoding: "jsonParsed", commitment: "confirmed" }], wallet);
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
          if (m.id !== undefined && typeof m.result === "number") {
            const wallet = asked.get(m.id);
            asked.delete(m.id);
            if (wallet) accounts.set(m.result, wallet);
          } else if (m.method === "slotNotification" && m.params && m.params.result) {
            handlers.onSlot(m.params.result.slot);
          } else if (m.method === "accountNotification" && m.params) {
            const wallet = accounts.get(m.params.subscription);
            const slot = m.params.result && m.params.result.context && m.params.result.context.slot;
            if (!wallet) return;
            read(wallet, Number.isInteger(slot) ? slot : null).then(
              ({ amount, slot: at }) => handlers.onBalance(wallet, amount, at === null ? slot : at),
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

module.exports = { BalanceFeed, wsProvider };
