"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-node-missing-"));
const node = path.join(dir, "neuron-node");
const program = path.join(dir, "program.so");
fs.writeFileSync(program, "");
process.env.NEURON_NODE_BIN = node;
const { startLocalNode } = require("../chain.cjs");
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const start = () => startLocalNode({ work: fs.mkdtempSync(path.join(dir, "work-")), programSo: program });

const posixOnly = { timeout: 20_000, skip: process.platform === "win32" };

test("a node program that this system can't run fails the start with why, and can be tried again", posixOnly, async () => {
  fs.rmSync(node, { force: true });
  fs.writeFileSync(node, "#!/no/such/interpreter\n", { mode: 0o755 });

  await assert.rejects(start(), /neuron-node could not be started: .*ENOENT/);
  await assert.rejects(start(), /neuron-node could not be started: .*ENOENT/);
});

test("a node program that may not be run fails the start with why", posixOnly, async () => {
  fs.rmSync(node, { force: true });
  fs.writeFileSync(node, "#!/bin/sh\nexit 0\n", { mode: 0o644 });

  await assert.rejects(start(), /neuron-node could not be started: .*EACCES/);
});
