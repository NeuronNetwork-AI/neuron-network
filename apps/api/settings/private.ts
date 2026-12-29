import path from "node:path";
import type { PrivateSettings } from "../private-questions/index.ts";
import type { Options } from "./options.ts";

const A_KEY = /^[0-9a-f]{64}$/;
const FEWEST = 8;

export function privateOf(options: Options): PrivateSettings | null {
  const machines = [...new Set((options.variable("PRIVATE_MACHINES") ?? "").split(/[\s,]+/).filter(Boolean))];
  if (machines.length === 0) return null;
  const wrong = machines.findIndex((machine) => !A_KEY.test(machine));
  if (wrong >= 0) throw new Error(`PRIVATE_MACHINES lists the keys of machines that answer private questions, and number ${wrong + 1} in the list isn't one`);
  if (machines.length < FEWEST) throw new Error(`PRIVATE_MACHINES needs ${FEWEST} machines or more, because a question is locked for at least that many, and it lists ${machines.length}`);
  const state = options.variable("TERMINAL_STATE");
  if (!state) throw new Error("PRIVATE_MACHINES needs TERMINAL_STATE: what proves a machine wrong is kept beside it");
  return { machines, marksFile: path.join(path.dirname(state), "private-marks.jsonl") };
}
