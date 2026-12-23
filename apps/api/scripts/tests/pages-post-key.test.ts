import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";

const SCRIPT = path.join(import.meta.dirname, "../pages-post.ts");
const RECORDER = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const run = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args, "--rpc", "http://127.0.0.1:9"], { encoding: "utf8", timeout: 30_000 });
  return [status, stdout, stderr];
};

test("a key that can't be used is refused under the option that gave it", () => {
  assert.deepEqual(run("--record", "story.jsonl", "--key", "[made-up-words]"), [1, "", "--key doesn't hold a keypair's JSON, a list of 64 numbers\n"]);
  assert.deepEqual(run("init", "--recorder", RECORDER, "--admin", "made-up-words"), [1, "", "--admin is neither a keypair's JSON nor a file that can be read (ENOENT)\n"]);
});
