"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { startDriver, skipWithout, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);

test("a driver with readers' terminals on answers its health check with the wallet gate's counts and keeps running", { skip, timeout: 60_000 }, async (t) => {
  const driver = await startDriver({ args: ["--reader-terminal"] });
  t.after(() => driver.stop());

  const answered = await fetch(`${driver.url}/feed/health`).then((r) => r.json(), () => null);

  assert.notEqual(answered, null, driver.output.text);
  assert.deepEqual([answered.status, answered.holders.feed], ["ok", null]);
  assert.equal((await fetch(`${driver.url}/feed/chat`)).status, 200);
});
