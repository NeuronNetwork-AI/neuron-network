import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runDriver, skipWithout, CHAT_MODEL, CHAT_DRIVER_NEEDS } from "./driver-start.ts";

const skip = skipWithout(...CHAT_DRIVER_NEEDS);

async function refusal(t: TestContext, value: string) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-odd-after-"));
  const driver = runDriver(["--model", CHAT_MODEL, "--port", "0", "--pause-ms", "600000"], { TERMINAL_WORK: work, TERMINAL_OPERATORS_ODD_AFTER: value });
  t.after(async () => {
    driver.child.kill("SIGTERM");
    await driver.exited;
    fs.rmSync(work, { recursive: true, force: true });
  });
  const serving = new Promise<string>((resolve) => driver.child.stderr?.on("data", () => driver.output.text.includes("; feed http://") && resolve("started")));
  return { code: await Promise.race([driver.exited, serving]), said: driver.output.text };
}

for (const value of ["0", "-1", "2.5", "three"]) {
  test(`the server refuses to start with TERMINAL_OPERATORS_ODD_AFTER=${value}`, { skip, timeout: 50_000 }, async (t) => {
    const { code, said } = await refusal(t, value);

    assert.equal(code, 1, said);
    assert.match(said, /TERMINAL_OPERATORS_ODD_AFTER must be a whole number of blocks, 1 or more/);
  });
}
