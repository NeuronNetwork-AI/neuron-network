import { readReports, versionOf } from "./reports-file.ts";
import type { Kind, Machine, Reports } from "./reports-file.ts";

const MOST_ROWS = 500;

export type CheckedKind = Kind & { model: string; passed: number; failed: number; refused: boolean };
type Verdict = Kind & { model: string; hasPassed: boolean };

const nameOf = ({ system, cards }: Kind): string => JSON.stringify([system, cards.map(({ name, driver }) => [name, driver])]);
const byMostPassed = (a: CheckedKind, b: CheckedKind): number => b.passed - a.passed || nameOf(a).localeCompare(nameOf(b)) || a.model.localeCompare(b.model);

function verdictsOf({ system, checks }: Machine): Map<string, Verdict> {
  const verdicts = new Map<string, Verdict>();
  for (const { model, cards, found } of checks) {
    const row = `${model} ${nameOf({ system, cards })}`;
    const hasFailedBefore = verdicts.get(row)?.hasPassed === false;
    verdicts.set(row, { system, cards, model, hasPassed: found === "passed" && !hasFailedBefore });
  }
  return verdicts;
}

export function checkedKinds({ machines, refused }: Reports): CheckedKind[] {
  const isRefused = new Set(refused.map(nameOf));
  const rows = new Map<string, CheckedKind>();
  for (const [row, { hasPassed, ...kind }] of machines.flatMap((machine) => [...verdictsOf(machine)])) {
    const known = rows.get(row) ?? { ...kind, passed: 0, failed: 0, refused: isRefused.has(nameOf(kind)) };
    known[hasPassed ? "passed" : "failed"] += 1;
    rows.set(row, known);
  }
  return [...rows.values()].sort(byMostPassed).slice(0, MOST_ROWS);
}

export function cardList(dataDir: string): () => CheckedKind[] {
  let kept: { version: string | null; list: CheckedKind[] } = { version: null, list: [] };
  return () => {
    const version = versionOf(dataDir);
    if (version !== kept.version) kept = { version, list: version === null ? [] : checkedKinds(readReports(dataDir)) };
    return kept.list;
  };
}
