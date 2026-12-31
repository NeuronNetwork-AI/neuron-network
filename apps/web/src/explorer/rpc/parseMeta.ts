import { parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { parseInstruction } from "./parseMessage.ts";
import type { RawInstruction } from "./parseMessage.ts";
import { allRead, isNatural, listOrNone, naturalOr, parseNatural, parseText } from "./shapes.ts";

export type InnerInstructions = {
  readonly index: number;
  readonly instructions: readonly RawInstruction[];
};

export type Meta = {
  readonly failure: string | undefined;
  readonly fee: number;
  readonly computeUnits: number;
  readonly logs: readonly string[];
  readonly preBalances: readonly number[];
  readonly postBalances: readonly number[];
  readonly inner: readonly InnerInstructions[];
  readonly loadedWritable: readonly string[];
  readonly loadedReadonly: readonly string[];
};

function parseInner(group: unknown): InnerInstructions | null {
  if (!isRecord(group) || !isNatural(group["index"])) return null;
  const instructions = parseEach(group["instructions"], parseInstruction);
  return instructions && { index: group["index"], instructions };
}

function loaded(addresses: unknown, kind: "writable" | "readonly"): string[] | null {
  if (addresses === undefined || addresses === null) return [];
  return isRecord(addresses) ? listOrNone(addresses[kind], parseText) : null;
}

export function parseMeta(meta: unknown): Meta | null {
  const record = meta === undefined || meta === null ? {} : meta;
  if (!isRecord(record)) return null;
  const shape = {
    failure: record["err"] ? JSON.stringify(record["err"]) : undefined,
    fee: naturalOr(record["fee"], 0),
    computeUnits: naturalOr(record["computeUnitsConsumed"], 0),
    logs: listOrNone(record["logMessages"], parseText),
    preBalances: listOrNone(record["preBalances"], parseNatural),
    postBalances: listOrNone(record["postBalances"], parseNatural),
    inner: listOrNone(record["innerInstructions"], parseInner),
    loadedWritable: loaded(record["loadedAddresses"], "writable"),
    loadedReadonly: loaded(record["loadedAddresses"], "readonly"),
  };
  return allRead(shape) ? shape : null;
}
