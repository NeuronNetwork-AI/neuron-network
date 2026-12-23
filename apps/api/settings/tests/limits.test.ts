import assert from "node:assert/strict";
import { test } from "node:test";
import { readSettings } from "../index.ts";

const read = (env: Record<string, string>, argv: string[] = []) => readSettings({ argv, env });
const ON_SOLANA = { TERMINAL_KEEP_CHAIN: "1", SETTLEMENT_RPC_URL: "http://solana.test", SETTLEMENT_SEQUENCER_KEYPAIR: "/keys/s.json" };

test("a block's answers hold a whole number of words, and at least one", () => {
  for (const words of ["0", "-1", "1.5"]) assert.throws(() => read({ LANE_MAX_POSITIONS: words }), { message: `LANE_MAX_POSITIONS is how many words one block's answers may hold, a whole number up to 1048576, not ${words}` });
  assert.equal(read({ MODEL_LANE: "1", LANE_MAX_POSITIONS: "1" }).chain.lane?.maxPositions, 1);
});

test("the graphics card is used only when LANE_GPU is 1", () => {
  const gpu = (value: string) => read({ MODEL_LANE: "1", LANE_GPU: value }).chain.lane?.gpu;

  assert.deepEqual([gpu("1"), gpu("0"), gpu("no")], [true, false, false]);
});

test("a chain number too big for Solana's program is refused by name", () => {
  assert.throws(() => read({ ...ON_SOLANA, SETTLEMENT_CHAIN_ID: "18446744073709551616" }), /SETTLEMENT_CHAIN_ID is a whole number/);
  assert.equal(read({ ...ON_SOLANA, SETTLEMENT_CHAIN_ID: "4294967296" }).chain.settlement?.chainId, 4_294_967_296);
});

test("a port below zero is refused by name", () => {
  assert.throws(() => read({ PORT: "-1" }), { message: "PORT or --port is a whole number from 0 to 65535, not -1" });
});

test("a story started without a seed takes one from the clock, so the next story is another", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_797_000_000_123 });

  assert.equal(read({}).story.seed, 123);
});
