import fs from "node:fs";
import path from "node:path";
import { REPORTS_FILE, versionOf } from "../cards/reports-file.ts";
import { isKept, wordsOf } from "../lending/node-files.ts";
import { networkVersion } from "./network-version.ts";
import { isOlder, versionIn } from "./version.ts";

export type SaidVersion = { software: string | null; old: boolean };
export type Versions = { ofMachine: (key: string) => SaidVersion; ofReport: (software: string) => SaidVersion };
type VersionsAsked = { nodeUrl: () => string; dataDir: string | null; log: (line: string) => void };

function machinesIn(dataDir: string): Map<string, string | null> {
  const kept: unknown = JSON.parse(fs.readFileSync(path.join(dataDir, REPORTS_FILE), "utf8"));
  const machines = isKept(kept) && isKept(kept["machines"]) ? kept["machines"] : {};
  return new Map(Object.entries(machines).map(([key, machine]) => [key, versionIn(isKept(machine) ? machine["software"] : null)]));
}

function machineVersions({ dataDir, log }: VersionsAsked): () => Map<string, string | null> {
  let kept: { of: string | null; versions: Map<string, string | null> } = { of: null, versions: new Map() };
  return () => {
    if (dataDir === null) return kept.versions;
    try {
      const of = versionOf(dataDir);
      if (of !== kept.of) kept = { of, versions: of === null ? new Map() : machinesIn(dataDir) };
    } catch (e) {
      log(`operators: which version each machine runs can't be read (${wordsOf(e)})`);
    }
    return kept.versions;
  };
}

export function versionsOf(asked: VersionsAsked): () => Promise<Versions> {
  const newest = networkVersion(asked.nodeUrl);
  const machines = machineVersions(asked);
  return async () => {
    const [network, running] = [await newest(), machines()];
    const said = (software: string | null): SaidVersion => ({ software, old: software !== null && network !== null && isOlder(software, network) });
    return { ofMachine: (key) => said(running.get(key) ?? null), ofReport: (software) => said(versionIn(software)) };
  };
}
