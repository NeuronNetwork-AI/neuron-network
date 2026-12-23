import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CHAIN, REPO } from "../../../packages/model-client/index.cjs";
import { freePort } from "./server-run.ts";

const NODE_BIN = process.env["NEURON_NODE_BIN"] || path.join(CHAIN, "target/release/neuron-node");
const PROGRAM = path.join(CHAIN, "target/deploy/neuron_llm_rollup.so");
const CLI = path.join(REPO, "packages/model/target/release/neuron-llm");
const SERVER = path.join(import.meta.dirname, "../server.ts");
const START_LIMIT_MS = 60_000;

export const weights = (name: string): string => path.join(REPO, "packages/model/weights", `${name}.nllm`);
export const CHAT_MODEL = "smollm2-360m-instruct";
export const CHAT_DRIVER_NEEDS = [NODE_BIN, PROGRAM, CLI, weights(CHAT_MODEL)];

export type Settings = Record<string, string | undefined>;
export type Driver = { child: ChildProcess; output: { text: string }; exited: Promise<number | string | null> };

export function skipWithout(...files: string[]): string | false {
  const missing = files.filter((file) => !fs.existsSync(file));
  return missing.length ? `missing ${missing.join(", ")}` : false;
}

function driverEnv(settings: Settings): Settings {
  const { PATH, HOME, NEURON_NODE_BIN } = process.env;
  return { PATH, HOME, ...(NEURON_NODE_BIN ? { NEURON_NODE_BIN } : {}), ...settings };
}

export function runDriver(args: string[], settings: Settings): Driver {
  const child = spawn(process.execPath, [SERVER, ...args], { cwd: REPO, env: driverEnv(settings), stdio: ["ignore", "pipe", "pipe"] });
  const output = { text: "" };
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (words) => (output.text += words));
  const exited = new Promise<number | string | null>((resolve) => child.on("close", (code, signal) => resolve(code ?? signal)));
  return { child, output, exited };
}

const answers = (url: string): Promise<boolean> => fetch(`${url}/feed/chat`).then(() => true, () => false);

async function until(condition: () => Promise<boolean>, { exited, output }: Driver): Promise<void> {
  let left: { how: number | string | null } | null = null;
  void exited.then((how) => (left = { how }));
  const deadline = Date.now() + START_LIMIT_MS;
  while (!(await condition())) {
    if (left) throw new Error(`the driver stopped (${(left as { how: unknown }).how}):\n${output.text}`);
    if (Date.now() > deadline) throw new Error(`the driver didn't get there in ${START_LIMIT_MS} ms:\n${output.text}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export async function startDriver({ args = [], settings = {} }: { args?: string[]; settings?: Settings } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-driver-"));
  const port = await freePort();
  const driver = runDriver(["--port", String(port), "--model", CHAT_MODEL, "--pause-ms", "600000", ...args], { TERMINAL_WORK: work, ...settings });
  const url = `http://127.0.0.1:${port}`;
  const stop = async (): Promise<void> => {
    driver.child.kill("SIGTERM");
    await driver.exited;
    fs.rmSync(work, { recursive: true, force: true });
  };
  try {
    await until(() => answers(url), driver);
  } catch (error) {
    await stop();
    throw error;
  }
  return { url, work, stop, ...driver };
}
export type RunningDriver = Awaited<ReturnType<typeof startDriver>>;
