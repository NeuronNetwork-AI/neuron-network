import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { contractFiles } from "../scripts/contract.ts";

test("openapi.json and the site's types match the server's routes: if not, run npm run api:contract", async () => {
  for (const { at, text } of await contractFiles()) {
    assert.ok(fs.readFileSync(at, "utf8") === text, `${path.basename(fileURLToPath(at))} is out of date: run npm run api:contract`);
  }
});
