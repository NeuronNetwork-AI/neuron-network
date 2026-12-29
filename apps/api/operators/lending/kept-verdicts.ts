import fs from "node:fs";
import { writeWhole } from "../../wallet-gate/index.ts";
import { isKept, wordsOf } from "./node-files.ts";

export type Verdict = { passes: boolean; at: number };
type Log = (line: string) => void;

const isVerdict = (value: unknown): value is Verdict => isKept(value) && typeof value["passes"] === "boolean" && Number.isFinite(value["at"]);

export function readVerdicts(file: string | null, log: Log): Map<string, Verdict> {
  if (!file || !fs.existsSync(file)) return new Map();
  try {
    const kept: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!isKept(kept)) throw new Error("it doesn't hold a list of wallets");
    return new Map(Object.entries(kept).filter((entry): entry is [string, Verdict] => isVerdict(entry[1])));
  } catch (e) {
    log(`lending: ${file} can't be read (${wordsOf(e)}): each linked wallet waits until its balance is read`);
    return new Map();
  }
}

export function writeVerdicts(file: string | null, verdicts: Map<string, Verdict>, log: Log): void {
  if (!file) return;
  try {
    writeWhole(file, JSON.stringify(Object.fromEntries(verdicts)));
  } catch (e) {
    log(`lending: which wallets pass couldn't be kept in ${file} (${wordsOf(e)})`);
  }
}
