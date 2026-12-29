import { isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import type { CastChange, CastSeed, ReaderSeed } from "./events.ts";
import { countOr, textOr, textOrNull, textsIn } from "./parseValues.ts";

export function parseCastSeed(value: unknown): CastSeed | null {
  if (!isRecord(value) || !isText(value["id"])) return null;
  return {
    id: value["id"],
    name: textOr(value["name"], ""),
    handle: textOr(value["handle"], ""),
    color: textOr(value["color"], ""),
    persona: textOrNull(value["persona"]),
    traits: textsIn(value["traits"]),
    session: textOrNull(value["session"]),
    lines: countOr(value["lines"], 0),
    tokens: countOr(value["tokens"], 0),
  };
}

export function parseCastChange(value: unknown): CastChange | null {
  if (!isRecord(value) || !isText(value["id"])) return null;
  const persona = textOrNull(value["persona"]);
  return { id: value["id"], persona, traits: textsIn(value["traits"]) };
}

export function parseReader(value: unknown): ReaderSeed | null {
  if (!isRecord(value)) return null;
  const { name, about, wallet } = value;
  if (!isText(name) || !isText(about) || !isText(wallet)) return null;
  return {
    name,
    about,
    wallet,
    by: textOrNull(value["by"]),
    lines: countOr(value["lines"], 0),
    isPlaying: Boolean(value["playing"]),
    isArriving: Boolean(value["arriving"]),
  };
}
