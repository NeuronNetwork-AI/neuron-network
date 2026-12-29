import { parseCharacter } from "../../character/character.ts";
import type { Character } from "../../character/character.ts";
import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { parseShare } from "../../wallet/shareLinks.ts";
import type { CharacterShare } from "../../wallet/shareLinks.ts";
import { countOr, listOf, textOr, textOrNull } from "../feed/parseValues.ts";

export type VisitLine = {
  readonly who: string | null;
  readonly line: string;
};

export type ReaderVisit = {
  readonly state: string;
  readonly isStaying: boolean;
  readonly ahead: number;
  readonly wait: number;
  readonly again: number;
  readonly was: string | null;
  readonly lines: readonly VisitLine[] | null;
};

export type ReaderProfile = {
  readonly name: string | null;
  readonly character: Character | null;
  readonly hasVisited: boolean;
  readonly visit: ReaderVisit;
  readonly share: CharacterShare | null;
};

function visitLine(value: unknown): VisitLine | null {
  if (!isRecord(value) || !isText(value["line"])) return null;
  return { who: textOrNull(value["who"]), line: value["line"] };
}

function parseVisit(value: unknown): ReaderVisit {
  const visit = isRecord(value) ? value : {};
  return {
    state: textOr(visit["state"], "idle"),
    isStaying: Boolean(visit["staying"]),
    ahead: countOr(visit["ahead"], 0),
    wait: countOr(visit["wait"], 0),
    again: countOr(visit["again"], 0),
    was: textOrNull(visit["was"]),
    lines: Array.isArray(visit["lines"]) ? listOf(visit["lines"], visitLine) : null,
  };
}

export function parseReaderProfile(value: unknown): ReaderProfile | null {
  if (!isRecord(value)) return null;
  const { visits } = value;
  return {
    name: textOrNull(value["name"]),
    character: parseCharacter(value["character"]),
    hasVisited: isCount(visits) && visits > 0,
    visit: parseVisit(value["visit"]),
    share: parseShare(value["share"]),
  };
}
