import { isRecord } from "../server/records.ts";

export type ListedMachine = {
  readonly machine: string;
  readonly lockKey: string;
};

export type Trial = {
  readonly model: string;
  readonly machines: readonly ListedMachine[];
};

function readMachine(line: string) {
  const listed: unknown = JSON.parse(line);
  if (!isRecord(listed)) throw new Error("The trial's list has a line that isn't a machine.");
  const { machine, lockKey, model } = listed;
  if (typeof machine !== "string" || typeof lockKey !== "string" || typeof model !== "string")
    throw new Error("The trial's list has a machine without a name, a lock key or a model.");
  return { machine, lockKey, model };
}

export function readTrial(list: unknown): Trial | null {
  if (typeof list !== "string") return null;
  const lines = list.split("\n").filter((line) => line.trim() !== "");
  const listed = lines.map(readMachine);
  const [first] = listed;
  if (!first) return null;
  const machines = listed.filter(({ model }) => model === first.model);
  return {
    model: first.model,
    machines: machines.map(({ machine, lockKey }) => ({ machine, lockKey })),
  };
}
