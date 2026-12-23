import { isRecord } from "../server/records.ts";
import type { CharacterShare } from "../wallet/shareLinks.ts";
import { isCount, isText, isTextOrNothing } from "../server/parseFields.ts";
import type { Character, Question, StoryLine, Visit } from "./profile.ts";

const NOT_IN_THE_STORY: Visit = { kind: "idle", secondsUntilAgain: 0 };

export function parseCharacter(value: unknown): Character | null {
  if (!isRecord(value)) return null;
  const { name, about, trait, type, love } = value;
  if (!isText(name) || !isText(about) || !isText(trait)) return null;
  return isText(type) && isText(love) ? { name, about, trait, type, love } : null;
}

export function parseVisit(value: unknown): Visit | null {
  if (value === null || value === undefined) return NOT_IN_THE_STORY;
  if (!isRecord(value)) return null;
  const { state, staying, ahead, again } = value;
  if (state === "now") return { kind: "now", isStaying: staying === true };
  if (state === "waiting") return { kind: "waiting", ahead: isCount(ahead) ? ahead : 0 };
  return state === "idle" ? { kind: "idle", secondsUntilAgain: isCount(again) ? again : 0 } : null;
}

export function parseStoryLine(value: unknown): StoryLine | null {
  if (!isRecord(value)) return null;
  const { who, line, at } = value;
  if (!isTextOrNothing(who) || !isText(line) || !isTextOrNothing(at)) return null;
  return { who: who || null, line, at: at ?? null };
}

export function parseQuestion(value: unknown): Question | null {
  if (!isRecord(value)) return null;
  const { to, text, line } = value;
  if (!isText(to) || !isText(text) || !isTextOrNothing(line)) return null;
  return { to, text, answer: line || null };
}

export function parseShare(value: unknown): CharacterShare | null {
  if (!isRecord(value)) return null;
  const { path, text } = value;
  return isText(path) && isText(text) ? { path, text } : null;
}
