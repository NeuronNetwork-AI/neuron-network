import fs from "node:fs";
import path from "node:path";
import { isKept, wordsOf } from "../lending/node-files.ts";
import { REPORTS_FILE, versionOf } from "./reports-file.ts";

type ModelsAsked = { dataDir: string | null; log: (line: string) => void };
type ModelsOf = (key: string) => string[];

function passedWith(check: unknown): string[] {
  if (!isKept(check) || check["found"] !== "passed") return [];
  const model = check["model"];
  return typeof model === "string" ? [model] : [];
}

function passedIn(machine: unknown): string[] {
  const checks: unknown[] = isKept(machine) && Array.isArray(machine["checks"]) ? machine["checks"] : [];
  return [...new Set(checks.flatMap(passedWith))].sort();
}

function machinesIn(dataDir: string): Map<string, string[]> {
  const kept: unknown = JSON.parse(fs.readFileSync(path.join(dataDir, REPORTS_FILE), "utf8"));
  const machines = isKept(kept) && isKept(kept["machines"]) ? kept["machines"] : {};
  return new Map(Object.entries(machines).map(([key, machine]) => [key, passedIn(machine)]));
}

export function machineModels({ dataDir, log }: ModelsAsked): () => ModelsOf {
  let kept: { of: string | null; models: Map<string, string[]> } = { of: null, models: new Map() };
  return () => {
    if (dataDir !== null) {
      try {
        const of = versionOf(dataDir);
        if (of !== kept.of) kept = { of, models: of === null ? new Map() : machinesIn(dataDir) };
      } catch (e) {
        log(`operators: which models each machine writes with can't be read (${wordsOf(e)})`);
      }
    }
    const { models } = kept;
    return (key) => models.get(key) ?? [];
  };
}
