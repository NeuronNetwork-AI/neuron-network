import { isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { countOr, parseKeptTurn, textOr } from "../conversation/reply.ts";
import type { KeptTurn } from "../conversation/reply.ts";

const RECENTS_MAX = 7;
const TURNS_KEPT = 40;
const TITLE_MAX = 120;

export type Recent = {
  readonly id: string;
  readonly title: string;
  readonly model: string | null;
  readonly name: string | undefined;
  readonly at: number;
  readonly turns: readonly KeptTurn[];
};

function parseRecent(value: unknown): Recent | null {
  if (!isRecord(value)) return null;
  const { id, title, model, name, at, turns } = value;
  if (!isText(id) || !isText(title) || !Array.isArray(turns)) return null;
  const saved: unknown[] = turns;
  return {
    id,
    title,
    model: textOr(model, null),
    name: textOr(name, undefined),
    at: countOr(at, 0),
    turns: saved.map(parseKeptTurn).filter((turn) => turn !== null),
  };
}

export function parseRecents(text: string | null): Recent[] {
  try {
    const list: unknown = JSON.parse(text || "[]");
    return Array.isArray(list) ? list.map(parseRecent).filter((recent) => recent !== null) : [];
  } catch {
    return [];
  }
}

export function newestFirst(list: readonly Recent[]): Recent[] {
  return list.toSorted((left, right) => right.at - left.at).slice(0, RECENTS_MAX);
}

type Start = Pick<Recent, "id" | "title" | "model" | "name" | "at">;

export function withStarted(list: readonly Recent[], start: Start): Recent[] {
  const others = list.filter((recent) => recent.id !== start.id);
  return [...others, { ...start, title: start.title.slice(0, TITLE_MAX), turns: [] }];
}

function merged(turns: readonly KeptTurn[], finished: readonly KeptTurn[]): KeptTurn[] {
  const byNumber = new Map([...turns, ...finished].map((turn) => [turn.turn, turn]));
  return [...byNumber.values()]
    .toSorted((left, right) => left.turn - right.turn)
    .slice(-TURNS_KEPT);
}

export function withTurns(
  list: readonly Recent[],
  unlisted: Start,
  finished: readonly KeptTurn[],
): Recent[] | null {
  const found = list.find((recent) => recent.id === unlisted.id);
  if (!found && !unlisted.title) return null;
  const recent = found ?? { ...unlisted, title: unlisted.title.slice(0, TITLE_MAX), turns: [] };
  const kept = { ...recent, turns: merged(recent.turns, finished), at: unlisted.at };
  return found ? list.map((other) => (other === found ? kept : other)) : [...list, kept];
}
