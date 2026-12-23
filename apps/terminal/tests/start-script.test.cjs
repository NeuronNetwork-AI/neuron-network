"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const SCRIPT = path.join(__dirname, "../deploy/start.sh");
const SAYS_WHAT_IT_GOT = `console.log(JSON.stringify({ args: process.argv.slice(2), bin: process.env.NEURON_NODE_BIN ?? null }));`;
const WAITS_TO_BE_STOPPED = `process.on("SIGTERM", () => { console.log("server got SIGTERM"); process.exit(3); }); setInterval(() => {}, 1000); console.log("ready");`;

function folderWith(t, server) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-sh-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "apps/terminal/deploy"), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(dir, "apps/terminal/deploy/start.sh"));
  fs.writeFileSync(path.join(dir, "apps/terminal/server.cjs"), server);
  return dir;
}

function start(t, dir, args = []) {
  const env = { ...process.env };
  delete env.NEURON_NODE_BIN;
  delete env.PWD;
  const child = spawn("sh", ["apps/terminal/deploy/start.sh", ...args], { cwd: dir, env, detached: true });
  const out = { text: "" };
  child.stdout.on("data", (chunk) => (out.text += chunk));
  t.after(() => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  });
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  const closed = new Promise((resolve) => child.on("close", resolve));
  return { child, out, ended, closed };
}

const serverSaw = (text) => JSON.parse(text.split("\n")[1]);

test("start.sh passes its arguments to the server unchanged", { timeout: 10_000 }, async (t) => {
  const dir = folderWith(t, SAYS_WHAT_IT_GOT);
  const run = start(t, dir, ["--host", "::", "--record", "two words.json", "--pause-ms", "2500", "*"]);

  await run.closed;

  assert.deepEqual(serverSaw(run.out.text).args, ["--host", "::", "--record", "two words.json", "--pause-ms", "2500", "*"]);
});

test("with no AVX2 build, start.sh names the plain node build and sets none", { timeout: 10_000 }, async (t) => {
  const dir = folderWith(t, SAYS_WHAT_IT_GOT);
  const run = start(t, dir);

  await run.closed;

  assert.equal(run.out.text.split("\n")[0], `node: ${dir}/apps/chain/target/release/neuron-node`);
  assert.equal(serverSaw(run.out.text).bin, null);
});

const hasAvx2 = process.platform === "linux" && /\bavx2\b/.test(fs.readFileSync("/proc/cpuinfo", "utf8"));

test("with an AVX2 build on an AVX2 machine, start.sh runs the server on it", { timeout: 10_000, skip: !hasAvx2 && "needs Linux on a CPU with AVX2: start.sh reads /proc/cpuinfo" }, async (t) => {
  const dir = folderWith(t, SAYS_WHAT_IT_GOT);
  fs.mkdirSync(path.join(dir, "apps/chain/target/release"), { recursive: true });
  fs.writeFileSync(path.join(dir, "apps/chain/target/release/neuron-node-avx2"), "#!/bin/sh\n", { mode: 0o755 });
  const run = start(t, dir);

  await run.closed;

  assert.equal(serverSaw(run.out.text).bin, `${dir}/apps/chain/target/release/neuron-node-avx2`);
});

test("start.sh ends with the server's exit code", { timeout: 10_000 }, async (t) => {
  const run = start(t, folderWith(t, "process.exit(7);"));

  const end = await run.ended;

  assert.deepEqual(end, { code: 7, signal: null });
});

test("a stop signal sent to start.sh reaches the server", { timeout: 10_000 }, async (t) => {
  const run = start(t, folderWith(t, WAITS_TO_BE_STOPPED));
  await new Promise((resolve) => run.child.stdout.on("data", () => run.out.text.includes("ready") && resolve()));

  run.child.kill("SIGTERM");
  const end = await run.ended;

  assert.deepEqual(end, { code: 3, signal: null });
  assert.match(run.out.text, /server got SIGTERM/);
});
