import assert from "node:assert/strict";
import fs from "node:fs";

export function arg<Fallback>(name: string, fallback: Fallback): string | true | Fallback {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith("--") ? true : v;
}

export const textArg = <Fallback>(name: string, fallback: Fallback): string | Fallback => arg(name, fallback) as string | Fallback;

export function nextArg<Fallback>(name: string, fallback: Fallback): string | Fallback {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : (process.argv[i + 1] as string);
}

export const messageOf = (e: unknown): unknown => (e instanceof Error && e.message) || e;

export function found<Found>(value: Found | null | undefined): Found {
  assert.ok(value !== null && value !== undefined);
  return value;
}

export function isCommand(file: string): boolean {
  const started = process.argv[1];
  return started !== undefined && fs.existsSync(started) && fs.realpathSync(started) === file;
}
