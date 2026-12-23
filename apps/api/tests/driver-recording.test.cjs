"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { runDriver, skipWithout, CHAT_MODEL, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);

test("a story on a real chain writes a turn, and its recording ends cleanly", { skip, timeout: 300_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-recording-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const record = path.join(dir, "recorded.json");
  const driver = runDriver(["--model", CHAT_MODEL, "--lane", "--turns", "1", "--record", record], { TERMINAL_WORK: path.join(dir, "chain") });
  t.after(() => driver.child.kill("SIGKILL"));

  const code = await driver.exited;

  assert.equal(code, 0, driver.output.text);
  const written = JSON.parse(fs.readFileSync(record, "utf8")).events.filter((e) => e.type === "end" || e.type === "pass");
  assert.equal(written.length, 1);
});
