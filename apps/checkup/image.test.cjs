"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { lastStage, argumentsOf, copyRepoFiles } = require("../api/tests/image-layout.ts");

const listening = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

async function freePort() {
  const server = http.createServer();
  const port = await listening(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function fakeRpc(t) {
  const calls = [];
  const server = http.createServer((req, res) => {
    calls.push(req.url);
    res.writeHead(500).end();
  });
  const port = await listening(server);
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${port}`, calls };
}

function started(child) {
  return new Promise((resolve, reject) => {
    let said = "";
    const hear = (chunk) => {
      said += chunk;
      if (said.includes("listening on")) resolve();
    };
    child.stdout.on("data", hear);
    child.stderr.on("data", hear);
    child.on("exit", (code) => reject(new assert.AssertionError({ message: `the server stopped with ${code}: ${said}` })));
  });
}

async function imageServer(t) {
  const container = fs.mkdtempSync(path.join(os.tmpdir(), "checkup-image-"));
  t.after(() => fs.rmSync(container, { recursive: true, force: true }));
  const lines = lastStage("deploy/checkup/Dockerfile");
  copyRepoFiles(lines, container);
  const [command, ...args] = JSON.parse(argumentsOf(lines, "CMD")[0]);
  assert.equal(command, "node");
  const rpc = await fakeRpc(t);
  const port = await freePort();
  const env = { PATH: process.env.PATH, PORT: String(port), CHECKUP_RPC: rpc.url };
  const child = spawn(process.execPath, args, { cwd: path.join(container, "app"), env });
  t.after(() => child.kill("SIGKILL"));
  await started(child);
  return { base: `http://127.0.0.1:${port}`, rpc };
}

test("the check-up image starts from its own files and answers its health check", { timeout: 20_000 }, async (t) => {
  const { base } = await imageServer(t);

  const answer = await fetch(`${base}/checkup/health`);

  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), { ok: true, scansToday: 0, cap: 2000 });
});

test("the check-up image refuses a scan of an invalid address without reading Solana", { timeout: 20_000 }, async (t) => {
  const { base, rpc } = await imageServer(t);

  const answer = await fetch(`${base}/checkup/scan`, { method: "POST", body: JSON.stringify({ address: "not-an-address" }) });

  assert.equal(answer.status, 400);
  assert.deepEqual(await answer.json(), { error: "That isn't a Solana address." });
  assert.deepEqual(rpc.calls, []);
});
