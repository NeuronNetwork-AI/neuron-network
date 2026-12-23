"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Keypair } = require("@solana/web3.js");
const { startDriver, skipWithout, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
const address = () => Keypair.generate().publicKey.toBase58();

test("after a restart, the list shows a writer that had just asked for work as reconnecting", { skip, timeout: 90_000 }, async (t) => {
  const [away, quiet] = [address(), address()];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-reconnecting-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  fs.mkdirSync(path.join(work, "data"));
  fs.writeFileSync(path.join(work, "data", "asked.json"), JSON.stringify({ [away]: Date.now() - 1000 }));
  const driver = await startDriver({ args: ["--lane", "--reader-terminal", "--keep-chain"], settings: { OPERATORS: "1", LANE_OPERATORS: `${away},${quiet}`, TERMINAL_WORK: work } });
  t.after(driver.stop);

  const { writers } = await (await fetch(`${driver.url}/feed/operators/list`)).json();

  assert.deepEqual(Object.fromEntries(writers.map((w) => [w.key, w.reconnecting])), { [away]: true, [quiet]: false });
});
