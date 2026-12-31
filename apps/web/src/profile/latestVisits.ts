import type { StoryLine } from "./profile.ts";

const VISITS_SHOWN = 3;

export type ShownVisit = {
  readonly at: string | null;
  readonly lines: readonly StoryLine[];
};

function withLine(visits: readonly ShownVisit[], line: StoryLine): readonly ShownVisit[] {
  const last = visits.at(-1);
  if (!last || last.at !== line.at) return [...visits, { at: line.at, lines: [line] }];
  return [...visits.slice(0, -1), { at: last.at, lines: [...last.lines, line] }];
}

export function latestVisits(lines: readonly StoryLine[]): readonly ShownVisit[] {
  return lines.reduce(withLine, []).slice(-VISITS_SHOWN).toReversed();
}

const FRIENDS: ReadonlyMap<string, string> = new Map([
  ["Lily", "s c-amber"],
  ["Ben", "s c-cyan"],
  ["Max", "s c-pink"],
]);

export function voiceClass(who: string | null): string {
  if (!who) return "s s--story";
  return FRIENDS.get(who) ?? "s s--own";
}
