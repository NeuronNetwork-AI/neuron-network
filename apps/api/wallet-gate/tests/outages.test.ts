import test from "node:test";
import assert from "node:assert/strict";
import { CHAIN, MINUTE, START, newWallet } from "./holders-bench.ts";
import { Holders, NEURON_MINT } from "../index.ts";
import { websocketProvider } from "../websocket-provider.ts";
import { BareSocket } from "./bare-socket.ts";
import type { Handlers } from "../balance-feed.ts";

test("a wallet last read empty is told that Solana can't be asked, not that it holds nothing", async () => {
  const clock = { t: START };
  let isDown = false;
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, now: () => clock.t, balance: async () => (isDown ? Promise.reject(new Error("down")) : 0n) });
  const wallet = newWallet();
  assert.equal((await holders.holding(wallet, 0)).ok, false);
  isDown = true;
  clock.t += MINUTE;

  await assert.rejects(holders.holding(wallet, 0), { code: "lookup", status: 503 });
});

test("a wallet with only one of its two token accounts subscribed isn't counted as watched", async () => {
  let refused: string | null = null;
  class HalfDeaf extends BareSocket {
    constructor() {
      super();
      setImmediate(() => this.onopen());
    }
    override send(text: string) {
      const { id, method, params }: { id: number; method: string; params: string[] } = JSON.parse(text);
      if (method === "accountSubscribe") refused ??= params[0] ?? null;
      setImmediate(() => this.onmessage({ data: JSON.stringify(refused && params[0] === refused ? { id, error: { message: "busy" } } : { id, result: id }) }));
    }
  }
  const connection = await websocketProvider({ name: "x", rpc: "rpc", ws: "ws", mint: NEURON_MINT, WebSocketImpl: HalfDeaf, retryMs: 0 }).open({} as Handlers);

  assert.equal(await connection.watch(newWallet()), false);
});
