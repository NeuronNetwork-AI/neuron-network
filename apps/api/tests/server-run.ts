import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomInt } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

const HOME = path.join(import.meta.dirname, "..");
const STAND_INS = path.join(import.meta.dirname, "stand-ins/preload.ts");
const LIMIT_MS = 60_000;
const KILLED = "SIGKILL";
const BELOW_HANDED_OUT_PORTS = { from: 20_000, to: 32_000 };
const PORT_TRIES = 20;

export type Step = [step: string, ...given: unknown[]];
export type Run = {
  child: ChildProcess;
  exited: Promise<number | string>;
  said: () => string;
  steps: () => Step[];
  names: () => string[];
  until: (isThere: () => boolean | Promise<boolean>) => Promise<void>;
  url: () => Promise<string>;
};
type Given = { args?: string[]; settings?: Record<string, string>; server?: string };

const serversIn = new Map<string, Array<() => Promise<void>>>();

export function place(t: Pick<TestContext, "after">): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-server-"));
  serversIn.set(dir, []);
  t.after(async () => {
    await Promise.all((serversIn.get(dir) ?? []).map((stop) => stop()));
    serversIn.delete(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" ? resolve(false) : reject(error)));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

export async function freePort(): Promise<number> {
  for (let tries = 0; tries < PORT_TRIES; tries++) {
    const port = randomInt(BELOW_HANDED_OUT_PORTS.from, BELOW_HANDED_OUT_PORTS.to);
    if (await isFree(port)) return port;
  }
  throw new Error(`no free port in ${PORT_TRIES} tries`);
}

function stepsIn(file: string): Step[] {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line): Step => JSON.parse(line));
}

export function runServer(t: Pick<TestContext, "after">, dir: string, { args = [], settings = {}, server = path.join(HOME, "server.ts") }: Given = {}): Run {
  const traced = path.join(fs.mkdtempSync(path.join(dir, "run-")), "steps.jsonl");
  const env = { PATH: process.env["PATH"], HOME: dir, TMPDIR: dir, TERMINAL_WORK: path.join(dir, "chain"), STAND_INS_TRACE: traced, ...settings };
  const child = spawn(process.execPath, ["--import", STAND_INS, server, ...args], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  let words = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (words += chunk));
  let left: number | string | null = null;
  const exited = new Promise<number | string>((resolve) => child.on("close", (code, signal) => resolve((left = code ?? signal ?? ""))));
  const stop = async (): Promise<void> => {
    child.kill(KILLED);
    await exited;
  };
  const stoppedWithDir = serversIn.get(dir);
  if (stoppedWithDir) stoppedWithDir.push(stop);
  else t.after(stop);
  const until = async (isThere: () => boolean | Promise<boolean>): Promise<void> => {
    const deadline = Date.now() + LIMIT_MS;
    while (!(await isThere())) {
      if (left !== null) throw new Error(`the server stopped (${left}):\n${words}`);
      if (Date.now() > deadline) throw new Error(`the server didn't get there in ${LIMIT_MS} ms:\n${words}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };
  const address = (): string | null => /feed (http:\/\/\S+)\/feed/.exec(words)?.[1] ?? null;
  return {
    child,
    exited,
    said: () => words,
    steps: () => stepsIn(traced),
    names: () => stepsIn(traced).map(([step]) => step),
    until,
    url: async () => {
      await until(() => address() !== null);
      return address() ?? "";
    },
  };
}
