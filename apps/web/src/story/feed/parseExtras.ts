import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import type { Ask, AskRules, Guest, GuestRules, Model } from "./events.ts";
import { countOrNull, textOr, textOrNull, textsIn } from "./parseValues.ts";

export function parseGuest(value: unknown): Guest | null {
  if (!isRecord(value) || !isText(value["name"])) return null;
  return {
    name: value["name"],
    about: textOr(value["about"], ""),
    wallet: textOrNull(value["wallet"]),
    by: textOrNull(value["by"]),
    isArriving: value["step"] === "arrives",
    said: countOrNull(value["said"]),
  };
}

export function parseAsk(value: unknown): Ask | null {
  if (!isRecord(value)) return null;
  const { id, by, text } = value;
  if (!(isText(id) || isCount(id)) || !isText(text)) return null;
  return { id: String(id), by: textOr(by, ""), text, isAskedAgain: Boolean(value["again"]) };
}

export function parseAskRules(value: unknown): AskRules | null {
  return isRecord(value) && isCount(value["max"]) ? { max: value["max"] } : null;
}

export function parseGuestRules(value: unknown): GuestRules | null {
  if (!isRecord(value)) return null;
  const { nameMin, nameMax } = value;
  if (!isCount(nameMin) || !isCount(nameMax)) return null;
  const traits = textsIn(value["traits"]);
  const types = textsIn(value["types"]);
  const loves = textsIn(value["loves"]);
  return { nameMin, nameMax, traits, types, loves };
}

export function parseModel(value: unknown): Model | null {
  if (!isRecord(value)) return null;
  const { sha256, bytes, parts } = value;
  if (!isText(sha256) || !isCount(bytes)) return null;
  return {
    sha256,
    bytes,
    name: textOrNull(value["name"]),
    program: textOr(value["program"], ""),
    partCount: Array.isArray(parts) ? parts.length : 0,
    isShared: Boolean(value["shared"]),
    isGenesis: Boolean(value["genesis"]),
  };
}
