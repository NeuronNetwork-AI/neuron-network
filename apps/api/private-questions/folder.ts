import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { readKnown } from "../../../packages/private-question/known/index.ts";
import type { ApprovedMachine, KnownQuestion } from "../../../packages/private-question/known/index.ts";
import { fromBase64, SMALLEST_GROUP } from "../../../packages/private-question/relay/index.ts";

const LOCK_KEY_BYTES = 1216;
const hex = z.string().regex(/^[0-9a-f]{64}$/);
const listedLine = z.object({
  machine: hex,
  lockKey: z.base64().transform(fromBase64).refine(({ length }) => length === LOCK_KEY_BYTES),
  model: hex,
});

export type ListedMachine = ApprovedMachine & { readonly model: string };
export type PrivateFolder = { readonly machines: readonly ListedMachine[]; readonly known: ReadonlyMap<string, readonly KnownQuestion[]>; readonly marksFile: string };

function readMachine(line: string): ListedMachine {
  const { machine, lockKey, model } = listedLine.parse(JSON.parse(line));
  return { id: machine, key: lockKey, model };
}

function readLines<Item>(file: string, readLine: (line: string) => Item): Item[] {
  return readFileSync(file, "utf8").split("\n").flatMap((line, at) => {
    if (line.trim() === "") return [];
    try {
      return [readLine(line)];
    } catch (cause) {
      throw new Error(`line ${at + 1} of ${file} can't be read`, { cause });
    }
  });
}

function whyNotReady(machines: readonly ListedMachine[], known: PrivateFolder["known"]): string | null {
  if (machines.length === 0) return "machines.jsonl lists no machine";
  for (const [model, holding] of Map.groupBy(machines, (machine) => machine.model)) {
    if (holding.length < SMALLEST_GROUP) return `a question is locked for at least ${SMALLEST_GROUP} machines, and machines.jsonl lists ${holding.length} with the model ${model}`;
    if (!known.has(model)) return `known-questions.jsonl has no question for the model ${model}, so its machines can't be tested`;
  }
  return null;
}

export function readFolder(folder: string): PrivateFolder {
  const listed = readLines(path.join(folder, "machines.jsonl"), readMachine);
  const machines = [...new Map(listed.map((machine) => [machine.id, machine])).values()];
  const known = Map.groupBy(readLines(path.join(folder, "known-questions.jsonl"), readKnown), ({ question }) => question.model);
  const problem = whyNotReady(machines, known);
  if (problem !== null) throw new Error(`private questions can't open from ${folder}: ${problem}`);
  return { machines, known, marksFile: path.join(folder, "marks.jsonl") };
}
