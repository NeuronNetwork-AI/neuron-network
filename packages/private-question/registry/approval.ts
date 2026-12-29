import type { ApprovedMachine } from "../group.ts";
import type { RegistryEntry } from "../receipt/index.ts";
import type { Entry } from "./entry.ts";

export type Rules = {
  readonly measurements: ReadonlySet<string>;
  readonly models: ReadonlySet<string>;
  readonly dataCenters: ReadonlyMap<number, ReadonlySet<number>>;
};
export type WhyNot = "ended" | "wrong-time" | "software-not-approved" | "place-not-approved" | "model-not-approved" | "model-not-held";

export function whyNot({ hasEnded, from, until, measurement, provider, dataCenter, models }: Entry, model: string, rules: Rules, now: number): WhyNot | null {
  if (hasEnded) return "ended";
  if (now < from || now >= until) return "wrong-time";
  if (!rules.measurements.has(measurement)) return "software-not-approved";
  if (!rules.dataCenters.get(provider)?.has(dataCenter)) return "place-not-approved";
  if (!rules.models.has(model)) return "model-not-approved";
  return models.includes(model) ? null : "model-not-held";
}

export const approvedFor = (model: string, entries: readonly Entry[], rules: Rules, now: number): Entry[] => entries.filter((entry) => whyNot(entry, model, rules, now) === null);

export const asMachine = ({ machine, key }: Entry): ApprovedMachine => ({ id: machine, key });

export const asRegistryEntry = ({ machine, models, from, until }: Entry): RegistryEntry => ({ machine, models, from, until });
