"use strict";

const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFile, execFileSync } = require("child_process");
const { REPO, lastStage, argumentsOf, copyRepoFiles } = require("../../../tests/image-layout.cjs");

const BUILT = [
  ["app/packages/model/target/release/neuron-llm", "model tool"],
  ["app/apps/chain/target/release/neuron-node", "node"],
  ["src/packages/model/weights/stand-in", "weights"],
];

function addStandIns(container) {
  for (const [file, what] of BUILT) {
    fs.mkdirSync(path.join(container, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(container, file), `#!/bin/sh\n# stand-in ${what}\n`, { mode: 0o755 });
  }
}

function linkRuntimePackages(app) {
  const { packages } = JSON.parse(fs.readFileSync(path.join(REPO, "package-lock.json"), "utf8"));
  const atTheTop = /^node_modules\/(@[^/]+\/)?[^/]+$/;
  const installed = Object.keys(packages).filter((name) => atTheTop.test(name) && !packages[name].dev && fs.existsSync(path.join(REPO, name)));
  for (const name of installed) {
    fs.mkdirSync(path.join(app, path.dirname(name)), { recursive: true });
    fs.symlinkSync(fs.realpathSync(path.join(REPO, name)), path.join(app, name));
  }
}

function runLinkSteps(lines, container) {
  const links = argumentsOf(lines, "RUN").filter((step) => step.includes("ln -s"));
  for (const step of links) execFileSync("sh", ["-ec", step.replaceAll("/src/", `${container}/src/`)], { cwd: path.join(container, "app") });
}

async function emptyServer() {
  const server = http.createServer((req, res) => res.writeHead(404).end("{}"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

function runIn(app, home, command, args, extra) {
  const env = { PATH: process.env.PATH, HOME: home, ...extra };
  return new Promise((resolve) => {
    execFile(command, args, { cwd: app, env, timeout: 20_000 }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, said: stdout + stderr }));
  });
}

async function oldPathImage() {
  const container = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "terminal-image-")));
  const app = path.join(container, "app");
  const lines = lastStage("deploy/terminal/Dockerfile");
  copyRepoFiles(lines, container);
  addStandIns(container);
  linkRuntimePackages(app);
  runLinkSteps(lines, container);
  const server = await emptyServer();
  const remove = () => {
    server.close();
    fs.rmSync(container, { recursive: true, force: true });
  };
  const at = (file) => path.join(container, file);
  const run = (command, args, env) => runIn(app, container, command, args, env);
  return { url: `http://127.0.0.1:${server.address().port}`, at, run, remove };
}

module.exports = { oldPathImage };
