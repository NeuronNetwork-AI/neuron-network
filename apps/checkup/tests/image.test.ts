import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { TestContext } from "node:test";
import { found } from "../../../tests/shared/found.ts";
import { lastStage, argumentsOf, copyRepoFiles, runLinkSteps } from "../../api/tests/image-layout.ts";

const listening = (server: http.Server) => new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

async function freePort(): Promise<number> {
  const server = http.createServer();
  const port = await listening(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function fakeRpc(t: TestContext) {
  const calls: (string | undefined)[] = [];
  const server = http.createServer((req, res) => {
    calls.push(req.url);
    res.writeHead(500).end();
  });
  const port = await listening(server);
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${port}`, calls };
}

function started(child: ChildProcessWithoutNullStreams): Promise<void> {
  return new Promise((resolve, reject) => {
    let said = "";
    const hear = (chunk: Buffer) => {
      said += chunk;
      if (said.includes("listening on")) resolve();
    };
    child.stdout.on("data", hear);
    child.stderr.on("data", hear);
    child.on("exit", (code) => reject(new assert.AssertionError({ message: `the server stopped with ${code}: ${said}` })));
  });
}

async function imageServer(t: TestContext, startCommand?: string[]) {
  const container = fs.mkdtempSync(path.join(os.tmpdir(), "checkup-image-"));
  t.after(() => fs.rmSync(container, { recursive: true, force: true }));
  const lines = lastStage("deploy/checkup/Dockerfile");
  copyRepoFiles(lines, container);
  runLinkSteps(lines, container);
  const [command, ...args]: string[] = startCommand ?? JSON.parse(found(argumentsOf(lines, "CMD")[0]));
  assert.equal(command, "node");
  const rpc = await fakeRpc(t);
  const port = await freePort();
  const env = { PATH: process.env["PATH"], PORT: String(port), CHECKUP_RPC: rpc.url };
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

test("the check-up image still starts by the server's old name", { timeout: 20_000 }, async (t) => {
  const { base } = await imageServer(t, ["node", "checkup/server.cjs"]);

  const answer = await fetch(`${base}/checkup/health`);

  assert.equal(answer.status, 200);
});

test("the check-up image refuses a scan of an invalid address without reading Solana", { timeout: 20_000 }, async (t) => {
  const { base, rpc } = await imageServer(t);

  const answer = await fetch(`${base}/checkup/scan`, { method: "POST", body: JSON.stringify({ address: "not-an-address" }) });

  assert.equal(answer.status, 400);
  assert.deepEqual(await answer.json(), { error: "That isn't a Solana address." });
  assert.deepEqual(rpc.calls, []);
});
