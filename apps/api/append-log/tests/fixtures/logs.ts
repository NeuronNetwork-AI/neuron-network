import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { AppendLog } from "../../index.ts";

export const MIB = 1024 * 1024;

export const line = (n: number, text: string) => ({ type: "line", n, who: "lily", line: text });
export const linesOf = (file: string): string[] => fs.readFileSync(file, "utf8").split("\n").filter(Boolean);

export function scratch(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "append-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "story.jsonl");
}

export function write(file: string, turns: number): AppendLog {
  const log = new AppendLog(file, () => Date.parse("2026-12-04T12:00:00.000Z"));
  log.add({ type: "start", chain: 1 });
  for (let n = 1; n <= turns; n++) log.add(n % 4 ? line(n, `Line number ${n}.`) : { type: "pass", n, who: "ben" });
  return log;
}
