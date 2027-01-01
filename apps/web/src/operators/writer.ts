import { isRecord } from "../server/records.ts";
import type { JsonRecord } from "../server/records.ts";
import { listIn, numberOr } from "./fields.ts";
import { versionOf } from "./version.ts";

export type Writer = {
  readonly key: string;
  readonly written: number;
  readonly late: number;
  readonly wrong: number;
  readonly out: boolean;
  readonly cards: number;
  readonly cardBytes: number;
  readonly shared: boolean;
  readonly reconnecting: boolean;
  readonly software: string | null;
  readonly old: boolean;
  readonly models: readonly string[];
};

function countsOf({ written, late, wrong }: JsonRecord) {
  if (typeof written !== "number" || typeof late !== "number") return null;
  return typeof wrong === "number" ? { written, late, wrong } : null;
}

export function parseWriter(writer: unknown): Writer | null {
  if (!isRecord(writer)) return null;
  const { key, out, cards, cardBytes, shared, reconnecting } = writer;
  const counts = countsOf(writer);
  if (typeof key !== "string" || !counts) return null;
  return {
    ...counts,
    key,
    out: out === true,
    cards: numberOr(cards, 0),
    cardBytes: numberOr(cardBytes, 0),
    shared: shared === true,
    reconnecting: reconnecting === true,
    software: versionOf(writer["software"]),
    old: writer["old"] === true,
    models: listIn(writer["models"]).filter((model) => typeof model === "string"),
  };
}
