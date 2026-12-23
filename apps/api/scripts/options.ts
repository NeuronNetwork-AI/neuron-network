import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function option(name: string): string | undefined;
export function option<Fallback>(name: string, fallback: Fallback): string | Fallback;
export function option(name: string, fallback?: unknown): unknown {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1] ?? fallback;
}

export const fileOption = (name: string, fallback: string): string => path.resolve(option(name, path.join(os.homedir(), fallback)).replace(/^~(?=\/)/, os.homedir()));

export function isCommand(file: string): boolean {
  const started = process.argv[1];
  return started !== undefined && fs.existsSync(started) && fs.realpathSync(started) === file;
}
