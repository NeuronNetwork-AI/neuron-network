import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { runDriver, skipWithout, CHAT_MODEL, CHAT_DRIVER_NEEDS } from "./driver-start.ts";
import type { Driver, Settings } from "./driver-start.ts";

const skip = skipWithout(...CHAT_DRIVER_NEEDS);

const SERVING = "; feed http://";
const ERROR_LINE = /^(\w*Error): /;

function filesFor(t: TestContext, accessFile?: string): Settings {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-gate-settings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const access = path.join(dir, "access.json");
  if (accessFile !== undefined) fs.writeFileSync(access, accessFile);
  return { TERMINAL_WORK: path.join(dir, "work"), GATE_ACCESS_FILE: access };
}

function serving(driver: Driver): Promise<string> {
  return new Promise((resolve) => {
    for (const stream of [driver.child.stdout, driver.child.stderr]) stream?.on("data", () => driver.output.text.includes(SERVING) && resolve("started"));
  });
}

async function refusal(t: TestContext, settings: Settings, accessFile?: string) {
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
const GATE_KEY = JSON.stringify(Array.from(Keypair.fromSeed(new Uint8Array(32).fill(7)).secretKey));
const REFUSED: [what: string, settings: Settings, accessFile: string | undefined, message: RegExp][] = [
  ["a dollar minimum of zero", { GATE_MIN_USD: "0" }, FREE, /GATE_MIN_USD is a number above zero, not 0/],
  ["an old-named minimum that isn't a number", { HOLDERS_MIN_USD: "fifty" }, FREE, /HOLDERS_MIN_USD is a number above zero, not fifty/],
  ["an access file that isn't there", {}, undefined, /ENOENT.*access\.json/],
  ["an access file that isn't JSON", {}, "{ models", /SyntaxError/],
  ["an access file that says neither free nor gated", {}, JSON.stringify({ models: { smollm2: "open" } }), /it is free or gated/],
  ["the lending gate's key given both as a file and as a setting", { LANE_GATE_KEY_FILE: "gate.json", LANE_GATE_KEY: GATE_KEY }, FREE, /Set LANE_GATE_KEY_FILE or LANE_GATE_KEY, not both/],
  ["a lending gate key that isn't a keypair", { LANE_GATE_KEY: "[1,2,3]" }, FREE, /The gate key isn't a keypair's JSON, a list of 64 numbers/],
  ["a lending gate key where no operator's machine can be let in", { LANE_GATE_KEY: GATE_KEY }, FREE, /neither LANE_OPERATORS nor LANE_INVITE_KEY lets any in/],
];
test.describe("refused at the start", () => {
  for (const [what, settings, accessFile, message] of REFUSED) {
    test(`the driver refuses to start with ${what}`, { skip, timeout: 50_000 }, async (t) => {
      const r = await refusal(t, settings, accessFile);

      assert.equal(r.code, 1, r.message);
      assert.match(r.message, message);
    });
  }
});
