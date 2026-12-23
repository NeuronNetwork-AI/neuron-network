import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { place } from "./server-run.ts";

const HOME = path.join(import.meta.dirname, "..");
const LIMIT = { timeout: 90_000 };
const REFUSED = /^Error: --model needs the name of a model/m;

const startedWithNoName = (file: string) => spawnSync(process.execPath, [file, "--model"], { encoding: "utf8" });

test("the server starts from server.ts, and from a link to it by an old name", LIMIT, (t) => {
  const server = path.join(HOME, "server.ts");
  const dir = place(t);
  const links = ["terminal.cjs", "server.cjs"].map((name) => path.join(dir, name));
  for (const link of links) fs.symlinkSync(server, link);

  for (const file of [server, ...links]) {
    const { status, stderr } = startedWithNoName(file);
    assert.deepEqual([file, status], [file, 1]);
    assert.match(stderr, REFUSED);
  }
});

test("the container starts the server from its entry", () => {
  const start = fs.readFileSync(path.join(HOME, "deploy/start.sh"), "utf8");

  assert.match(start, /^exec node apps\/api\/server\.ts "\$@"$/m);
});

test("every command of the scripts runs from a link too, and says what it needs", LIMIT, (t) => {
  const link = path.join(place(t), "pages-check.cjs");
  fs.symlinkSync(path.join(HOME, "scripts/pages-check.ts"), link);

  const { status, stderr } = spawnSync(process.execPath, [link], { encoding: "utf8" });

  assert.equal(status, 1);
  assert.match(stderr, /^usage: node apps\/api\/scripts\/pages-check\.ts --rpc /m);
});
