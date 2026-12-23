import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { contractFiles } from "../scripts/contract.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

test("openapi.json and the site's types match the server's routes: if not, run npm run api:contract", async () => {
  for (const { at, text } of await contractFiles()) {
    assert.ok(fs.readFileSync(at, "utf8") === text, `${path.basename(fileURLToPath(at))} is out of date: run npm run api:contract`);
  }
});

test("the check for breaking changes fails when it has nothing it can compare with", () => {
  const { status, stderr } = spawnSync("sh", ["apps/api/scripts/contract-breaks.sh", "no-such-branch"], { cwd: ROOT, encoding: "utf8" });

  assert.notEqual(status, 0);
  assert.match(stderr, /no-such-branch/);
});
