"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "../../../..");

test("without a Solana address to ask, the pages check says how it is used", () => {
  const { status, stderr } = spawnSync(process.execPath, [path.join(__dirname, "../pages-check.ts")], { encoding: "utf8" });

  assert.match(stderr, /^usage: node apps\/api\/scripts\/pages-check\.ts --rpc /m);
  assert.equal(status, 1);
});

test("the suite that runs on a validator, which ts-node compiles, can load what reads the pages back", () => {
  const load = 'require("ts-node").register({ project: "./tsconfig.json", transpileOnly: true }); console.log(typeof require("./apps/api/scripts/pages-reading.ts").readBack);';
  const { stdout, stderr } = spawnSync(process.execPath, ["-e", load], { cwd: ROOT, encoding: "utf8" });
  assert.equal(stdout, "function\n", stderr);
});
