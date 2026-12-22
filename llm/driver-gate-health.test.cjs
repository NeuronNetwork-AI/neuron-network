"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { startDriver, skipWithout, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");
const { failsUntilFixed } = require("../tests/fails-until-fixed.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
const bug = "terminal.cjs declares gateFeed inside the readers' block, so asking a readers' driver for its health stops the whole driver";

test("a driver with readers' terminals on answers its health check with the wallet gate's counts and keeps running", { skip, timeout: 60_000 }, failsUntilFixed(bug, async (t) => {
  const driver = await startDriver({ args: ["--reader-terminal"] });
  t.after(() => driver.stop());

  const answered = await fetch(`${driver.url}/feed/health`).then((r) => r.json(), () => null);

  assert.notEqual(answered, null, driver.output.text);
  assert.deepEqual([answered.status, answered.holders.feed], ["ok", null]);
  assert.equal((await fetch(`${driver.url}/feed/chat`)).status, 200);
}));
