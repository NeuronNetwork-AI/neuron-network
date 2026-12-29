import { isCount, isTextOrNothing } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";
import type { JsonRecord } from "../server/records.ts";
import { areTexts, isCountOrNothing, isFlag } from "./fields.ts";
import type { Dealings, Fake, Lookalike, Loss, Moved } from "./report.ts";

function parseDealings(value: unknown): Dealings | null {
  if (!isRecord(value)) return null;
  const { paid, got, last } = value;
  if (!isCount(paid) || !isCount(got) || !isCountOrNothing(last)) return null;
  return { paid, got, last: last ?? null };
}

function parseMoved(value: unknown): Moved | null {
  if (!isRecord(value) || !areTexts(value, ["asset", "amount"])) return null;
  const { asset, amount, decimals } = value;
  if (!isCountOrNothing(decimals)) return null;
  return { asset, amount, decimals: decimals ?? null };
}

function parseLookalike(value: JsonRecord): Lookalike | null {
  if (!areTexts(value, ["fake", "imitates", "ends", "sig"])) return null;
  const { fake, imitates, ends, sig } = value;
  if (ends !== "both" && ends !== "start" && ends !== "end") return null;
  const real = parseDealings(value["real"]);
  if (!real && value["real"] !== null && value["real"] !== undefined) return null;
  return { fake, imitates, ends, sig, real };
}

export function parseFake(value: unknown): Fake | null {
  if (!isRecord(value)) return null;
  const lookalike = parseLookalike(value);
  const dust = parseMoved(value["dust"]);
  const { firstAt, times, after } = value;
  if (!lookalike || !dust || !isCount(times)) return null;
  if (!isCountOrNothing(firstAt) || !isCountOrNothing(after)) return null;
  return { ...lookalike, dust, times, firstAt: firstAt ?? null, after: after ?? null };
}

export function parseLoss(value: unknown): Loss | null {
  if (!isRecord(value) || !isTextOrNothing(value["asset"])) return null;
  const lookalike = parseLookalike(value);
  const moved = parseMoved(value);
  const { at, dustFirst } = value;
  if (!lookalike || !moved || !isCountOrNothing(at) || !isFlag(dustFirst)) return null;
  return { ...lookalike, ...moved, dustFirst, at: at ?? null };
}
