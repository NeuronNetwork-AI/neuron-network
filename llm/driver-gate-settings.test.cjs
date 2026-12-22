"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { runDriver, skipWithout, CHAT_MODEL, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);

const SERVING = "; feed http://";
const ERROR_LINE = /^(\w*Error): /;

function filesFor(t, accessFile) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-gate-settings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const access = path.join(dir, "access.json");
  if (accessFile !== undefined) fs.writeFileSync(access, accessFile);
  return { TERMINAL_WORK: path.join(dir, "work"), GATE_ACCESS_FILE: access };
}

function serving(driver) {
  return new Promise((resolve) => {
    for (const stream of [driver.child.stdout, driver.child.stderr]) stream.on("data", () => driver.output.text.includes(SERVING) && resolve("started"));
  });
}

async function refusal(t, settings, accessFile) {
  const files = filesFor(t, accessFile);
  const driver = runDriver(["--reader-terminal", "--model", CHAT_MODEL, "--port", "0", "--pause-ms", "600000"], { ...files, ...settings });
  t.after(async () => {
    driver.child.kill("SIGTERM");
    await driver.exited;
  });
  const code = await Promise.race([driver.exited, serving(driver)]);
  const message = driver.output.text.split("\n").find((line) => ERROR_LINE.test(line)) || driver.output.text;
  return { code, message };
}

const FREE = JSON.stringify({ models: {} });
const REFUSED = [
  ["a dollar minimum of zero", { GATE_MIN_USD: "0" }, FREE, /GATE_MIN_USD is a number above zero, not 0/],
  ["an old-named minimum that isn't a number", { HOLDERS_MIN_USD: "fifty" }, FREE, /HOLDERS_MIN_USD is a number above zero, not fifty/],
  ["an access file that isn't there", {}, undefined, /ENOENT.*access\.json/],
  ["an access file that isn't JSON", {}, "{ models", /SyntaxError/],
  ["an access file that says neither free nor gated", {}, JSON.stringify({ models: { smollm2: "open" } }), /it is free or gated/],
];
test.describe("refused at the start", { concurrency: true }, () => {
  for (const [what, settings, accessFile, message] of REFUSED) {
    test(`the driver refuses to start with ${what}`, { skip, timeout: 50_000 }, async (t) => {
      const r = await refusal(t, settings, accessFile);

      assert.equal(r.code, 1, r.message);
      assert.match(r.message, message);
    });
  }
});
