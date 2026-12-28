import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { option, fileOption } from "../options.ts";

function given(t: TestContext, ...options: string[]): void {
  const { argv } = process;
  t.after(() => (process.argv = argv));
  process.argv = ["node", "story-backup.ts", ...options];
}

test("an option is what follows its name, or the fallback when nothing does", (t) => {
  given(t, "--out", "copy.jsonl", "--url");

  assert.equal(option("out", "other.jsonl"), "copy.jsonl");
  assert.equal(option("url", "https://example.com"), "https://example.com");
  assert.equal(option("story", null), null);
});

test("files named with a tilde, or not named, are under the home directory", (t) => {
  given(t, "--out", "~/copies/story.jsonl");

  assert.equal(fileOption("out", "elsewhere.jsonl"), path.join(os.homedir(), "copies", "story.jsonl"));
  assert.equal(fileOption("story", ".config/story.jsonl"), path.join(os.homedir(), ".config", "story.jsonl"));
});
