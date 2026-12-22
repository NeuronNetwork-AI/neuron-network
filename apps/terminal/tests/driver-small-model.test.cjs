"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { runDriver, ownCheckout, skipWithout, weights, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");
const { failsUntilFixed } = require("../../../tests/fails-until-fixed.cjs");

const [nodeBin, program, cli] = CHAT_DRIVER_NEEDS;
const skip = skipWithout(nodeBin, program, cli, weights("stories260K"));
const bug = "apps/terminal/server.cjs main() reads `question`, which only runChat() declares, so every turn on a small model fails";

test("the story on a small model writes a turn and the recording ends cleanly", { skip, timeout: 45_000 }, failsUntilFixed(bug, async (t) => {
  const checkout = ownCheckout();
  t.after(checkout.remove);
  const record = path.join(checkout.root, "recorded.json");
  const driver = runDriver(["--model", "stories260K", "--turns", "1", "--record", record], {}, checkout.root);
  t.after(() => driver.child.kill("SIGKILL"));

  const code = await driver.exited;

  assert.equal(code, 0, driver.output.text);
  const written = JSON.parse(fs.readFileSync(record, "utf8")).events.filter((e) => e.type === "end" || e.type === "pass");
  assert.equal(written.length, 1);
}));
