import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startDriver, skipWithout, CHAT_DRIVER_NEEDS } from "./driver-start.ts";

const skip = skipWithout(...CHAT_DRIVER_NEEDS);

test("a server stopped while it writes a turn saves the story, with that turn still to write", { skip, timeout: 90_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-stopped-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = path.join(dir, "state.json");
  const driver = await startDriver({ settings: { TERMINAL_STATE: state } });
  await driver.stop();
  assert.match(driver.output.text, /stopping: the story is saved/);
  const { n, chainNo } = JSON.parse(fs.readFileSync(state, "utf8"));
  assert.deepEqual([n, chainNo], [1, 1]);
});
