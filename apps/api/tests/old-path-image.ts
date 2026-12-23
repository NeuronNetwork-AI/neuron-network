import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { REPO, lastStage, argumentsOf, copyRepoFiles } from "./image-layout.ts";

type Ran = { code: unknown; said: string };
type Run = (command: string, args: string[], settings?: Record<string, string>) => Promise<Ran>;
export type OldPathImage = { url: string; at: (file: string) => string; run: Run; remove: () => void };

const BUILT = [
  ["app/packages/model/target/release/neuron-llm", "model tool"],
  ["app/apps/chain/target/release/neuron-node", "node"],
  ["src/packages/model/weights/stand-in", "weights"],
] as const;

function addStandIns(container: string): void {
  for (const [file, what] of BUILT) {
    fs.mkdirSync(path.join(container, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(container, file), `#!/bin/sh\n# stand-in ${what}\n`, { mode: 0o755 });
  }
}

function linkRuntimePackages(app: string): void {
  const { packages }: { packages: Record<string, { dev?: boolean }> } = JSON.parse(fs.readFileSync(path.join(REPO, "package-lock.json"), "utf8"));
  const atTheTop = /^node_modules\/(@[^/]+\/)?[^/]+$/;
  const installed = Object.keys(packages).filter((name) => atTheTop.test(name) && !packages[name]?.dev && fs.existsSync(path.join(REPO, name)));
  for (const name of installed) {
    fs.mkdirSync(path.join(app, path.dirname(name)), { recursive: true });
    fs.symlinkSync(fs.realpathSync(path.join(REPO, name)), path.join(app, name));
  }
}

function runLinkSteps(lines: string[], container: string): void {
  const links = argumentsOf(lines, "RUN").filter((step) => step.includes("ln -s"));
  for (const step of links) execFileSync("sh", ["-ec", step.replaceAll("/src/", `${container}/src/`)], { cwd: path.join(container, "app") });
}

async function emptyServer(): Promise<http.Server> {
  const server = http.createServer((req, res) => res.writeHead(404).end("{}"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

function runIn(app: string, home: string, ...[command, args, settings]: Parameters<Run>): Promise<Ran> {
  const env = { PATH: process.env["PATH"], HOME: home, ...settings };
  return new Promise((resolve) => {
    execFile(command, args, { cwd: app, env, timeout: 20_000 }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, said: stdout + stderr }));
  });
}

export async function oldPathImage(): Promise<OldPathImage> {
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
  const at = (file: string) => path.join(container, file);
  const run: Run = (...given) => runIn(app, container, ...given);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, at, run, remove };
}
