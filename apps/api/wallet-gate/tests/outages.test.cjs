"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { CHAIN, MINUTE, START, newWallet } = require("../holders-bench.ts");
const { Holders, NEURON_MINT } = require("../index.ts");
const { websocketProvider } = require("../websocket-provider.ts");

test("a wallet last read empty is told that Solana can't be asked, not that it holds nothing", async () => {
  const clock = { t: START };
  let isDown = false;
  const holders = new Holders({ chain: CHAIN, now: () => clock.t, balance: async () => (isDown ? Promise.reject(new Error("down")) : 0n) });
  const wallet = newWallet();
  assert.equal((await holders.holding(wallet, 0)).ok, false);
  isDown = true;
  clock.t += MINUTE;

  await assert.rejects(holders.holding(wallet, 0), { code: "lookup", status: 503 });
});

test("a wallet with only one of its two token accounts subscribed isn't counted as watched", async () => {
  let refused = null;
  class HalfDeaf {
    constructor() {
      setImmediate(() => this.onopen());
    }
    send(text) {
      const { id, method, params } = JSON.parse(text);
      if (method === "accountSubscribe") refused ??= params[0];
      setImmediate(() => this.onmessage({ data: JSON.stringify(refused && params[0] === refused ? { id, error: { message: "busy" } } : { id, result: id }) }));
    }
    close() {}
  }
  const connection = await websocketProvider({ name: "x", rpc: "rpc", ws: "ws", mint: NEURON_MINT, WebSocketImpl: HalfDeaf, retryMs: 0 }).open({});

  assert.equal(await connection.watch(newWallet()), false);
});
