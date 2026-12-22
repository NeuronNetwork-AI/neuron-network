"use strict";

const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { CHAIN, REPO } = require("../../../packages/model-client/index.cjs");

const NODE_BIN = process.env.NEURON_NODE_BIN || path.join(CHAIN, "target/release/neuron-node");
const PROGRAM = path.join(CHAIN, "target/deploy/neuron_llm_rollup.so");
const CLI = path.join(REPO, "packages/model/target/release/neuron-llm");
const weights = (name) => path.join(REPO, "packages/model/weights", `${name}.nllm`);
const CHAT_MODEL = "smollm2-360m-instruct";
const CHAT_DRIVER_NEEDS = [NODE_BIN, PROGRAM, CLI, weights(CHAT_MODEL)];

function skipWithout(...files) {
  const missing = files.filter((f) => !fs.existsSync(f));
  return missing.length ? `missing ${missing.join(", ")}` : false;
}

function driverEnv(settings) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ...settings };
  if (process.env.NEURON_NODE_BIN && !env.NEURON_NODE_BIN) env.NEURON_NODE_BIN = process.env.NEURON_NODE_BIN;
  return env;
}

const LINKED = ["node_modules", "packages/model/target", "packages/model/weights", "apps/chain/target/release", "apps/chain/target/deploy"];
const COPIED = ["packages/lane-client", "packages/model-client"];

function ownCheckout() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-checkout-"));
  for (const dir of COPIED) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    for (const file of fs.readdirSync(path.join(REPO, dir))) if (/\.(cjs|json)$/.test(file)) fs.copyFileSync(path.join(REPO, dir, file), path.join(root, dir, file));
  }
  fs.cpSync(path.join(REPO, "apps/terminal"), path.join(root, "apps/terminal"), { recursive: true });
  for (const dir of ["packages/model", "apps/chain/target"]) fs.mkdirSync(path.join(root, dir), { recursive: true });
  for (const link of LINKED) fs.symlinkSync(path.join(REPO, link), path.join(root, link));
  const remove = () => {
    for (const link of LINKED) fs.unlinkSync(path.join(root, link));
    fs.rmSync(root, { recursive: true, force: true });
  };
  return { root, remove };
}

function runDriver(args, settings, root = REPO) {
  const child = spawn(process.execPath, [path.join(root, "apps/terminal/server.cjs"), ...args], { cwd: root, env: driverEnv(settings), stdio: ["ignore", "pipe", "pipe"] });
  const output = { text: "" };
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (output.text += d));
  const exited = new Promise((resolve) => child.on("close", (code, signal) => resolve(code ?? signal)));
  return { child, output, exited };
}

function freePort() {
  return new Promise((resolve) => {
    const server = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function answers(url) {
  try {
    await fetch(`${url}/feed/chat`);
    return true;
  } catch {
    return false;
  }
}

const START_LIMIT_MS = 30_000;

async function until(condition, { exited, output }) {
  let left = null;
  exited.then((how) => (left = how));
  const deadline = Date.now() + START_LIMIT_MS;
  while (!(await condition())) {
    if (left !== null) throw new Error(`the driver stopped (${left}):\n${output.text}`);
    if (Date.now() > deadline) throw new Error(`the driver didn't get there in ${START_LIMIT_MS} ms:\n${output.text}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function startDriver({ args = [], settings = {} } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-driver-"));
  const port = await freePort();
  const driver = runDriver(["--port", String(port), "--model", CHAT_MODEL, "--pause-ms", "600000", ...args], { TERMINAL_WORK: work, ...settings });
  const url = `http://127.0.0.1:${port}`;
  const stop = async () => {
    driver.child.kill("SIGTERM");
    await driver.exited;
    fs.rmSync(work, { recursive: true, force: true });
  };
  try {
    await until(() => answers(url), driver);
  } catch (e) {
    await stop();
    throw e;
  }
  return { url, work, stop, ...driver };
}

module.exports = { startDriver, runDriver, ownCheckout, skipWithout, weights, CHAT_MODEL, CHAT_DRIVER_NEEDS };
