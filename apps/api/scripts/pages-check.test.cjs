"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { spawnSync } = require("child_process");

test("without a Solana address to ask, the pages check says how it is used", () => {
  const { status, stderr } = spawnSync(process.execPath, [path.join(__dirname, "pages-check.cjs")], { encoding: "utf8" });

  assert.match(stderr, /^usage: node apps\/api\/scripts\/pages-check\.cjs --rpc /m);
  assert.equal(status, 1);
});
