"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { startDriver, skipWithout, weights, CHAT_MODEL, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);

test("the models feed gives the size of the chat model's file on a chain with the model lane", { skip, timeout: 90_000 }, async (t) => {
  const driver = await startDriver({ args: ["--lane", "--reader-terminal", "--keep-chain"] });
  t.after(driver.stop);

  const { models } = await (await fetch(`${driver.url}/feed/models`)).json();

  assert.deepEqual(models.map((m) => m.bytes), [fs.statSync(weights(CHAT_MODEL)).size]);
});
