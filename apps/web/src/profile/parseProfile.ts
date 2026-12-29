import { parseCharacter } from "../character/character.ts";
import { isCount, isText, isTextOrNothing, parseEach } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";
import type { JsonRecord } from "../server/records.ts";
import { parseShare } from "../wallet/shareLinks.ts";
import { parseQuestion, parseStoryLine, parseVisit } from "./parseStory.ts";
import type { Counts, Profile } from "./profile.ts";

function parseIdentity({ wallet, name, since }: JsonRecord) {
  if (!isText(wallet) || !isTextOrNothing(name) || !isTextOrNothing(since)) return null;
  return { wallet, name: name || null, since: since || null };
}

function parseCounts({ visits, said, questions, picks }: JsonRecord): Counts | null {
  if (!isRecord(questions) || !isRecord(picks)) return null;
  const { asked } = questions;
  const { marked } = picks;
  if (!isCount(visits) || !isCount(said)) return null;
  return isCount(asked) && isCount(marked) ? { visits, said, asked, marked } : null;
}

function parseCast({ character, visit, share }: JsonRecord) {
  const parsedCharacter = character === null ? null : parseCharacter(character);
  const parsedVisit = parseVisit(visit);
  if (character !== null && parsedCharacter === null) return null;
  if (parsedVisit === null) return null;
  return { character: parsedCharacter, visit: parsedVisit, share: parseShare(share) };
}

function parseActivity({ lines, questions }: JsonRecord) {
  if (!isRecord(questions)) return null;
  const parsedLines = parseEach(lines, parseStoryLine);
  const recent = parseEach(questions["recent"], parseQuestion);
  return parsedLines && recent ? { lines: parsedLines, questions: recent } : null;
}

export function parseProfile(value: unknown): Profile | null {
  if (!isRecord(value)) return null;
  const identity = parseIdentity(value);
  const counts = parseCounts(value);
  const cast = parseCast(value);
  const activity = parseActivity(value);
  if (!identity || !counts || !cast || !activity) return null;
  return { ...identity, counts, ...cast, ...activity };
}
