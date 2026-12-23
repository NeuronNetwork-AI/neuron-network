import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Access } from "../access-file.ts";

function scratch(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-edges-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function accessFile(t: TestContext, content?: unknown): string {
  const file = path.join(scratch(t), "access.json");
  if (content !== undefined) fs.writeFileSync(file, JSON.stringify(content));
  return file;
}

test("an access file that is missing at the start stops it", (t) => {
  assert.throws(() => new Access(accessFile(t)), { code: "ENOENT" });
});

for (const [what, content] of [["a list", []], ["nothing", null], ["a list of models", { models: [] }]]) {
  test(`an access file that holds ${what} stops the start`, (t) => {
    assert.throws(() => new Access(accessFile(t, content)), /access file/);
  });
}

test("an access file removed while running leaves the last one standing", (t) => {
  const file = accessFile(t, { models: { big: "gated" } });
  const access = new Access(file);

  fs.rmSync(file);

  assert.equal(access.of("models", "big", "free"), "gated");
});

test("a model the service doesn't have, named in the access file, changes nothing for the others", (t) => {
  const access = new Access(accessFile(t, { models: { nothing_here: "gated", small: "free" } }));

  assert.equal(access.of("models", "small", "gated"), "free");
  assert.equal(access.of("models", "big", "gated"), "gated");
});
