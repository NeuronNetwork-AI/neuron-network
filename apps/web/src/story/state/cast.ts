import type { CastChange, CastSeed } from "../feed/events.ts";
import { capitalised } from "./numbers.ts";
import type { CastMember } from "./storyState.ts";

const NARRATOR = "narrator";

export function nameOf(cast: readonly CastMember[] | null, id: string): string {
  if (id === NARRATOR) return "Narrator";
  const member = cast?.find((candidate) => candidate.id === id);
  if (!member) return capitalised(id);
  return member.name || capitalised(member.handle);
}

export function voiceName(cast: readonly CastMember[] | null, id: string): string {
  return id === NARRATOR ? "the narrator" : nameOf(cast, id);
}

export function greetedCast(seeds: readonly CastSeed[]): readonly CastMember[] {
  const byId = new Map(seeds.map((seed) => [seed.id, { ...seed, isSpeaking: false }]));
  return [...byId.values()];
}

export function refreshedCast(
  cast: readonly CastMember[] | null,
  seeds: readonly CastSeed[],
): readonly CastMember[] {
  const byId = new Map((cast ?? []).map((member) => [member.id, member]));
  seeds.forEach((seed) => {
    const known = byId.get(seed.id);
    const { persona, traits, session, lines, tokens } = seed;
    const next = known
      ? { ...known, persona, traits, session, lines, tokens }
      : { ...seed, isSpeaking: false };
    byId.set(seed.id, next);
  });
  return [...byId.values()];
}

export function withMember(
  cast: readonly CastMember[] | null,
  id: string,
  change: (member: CastMember) => CastMember,
): readonly CastMember[] | null {
  if (!cast?.some((member) => member.id === id)) return cast;
  return cast.map((member) => (member.id === id ? change(member) : member));
}

export function silenced(cast: readonly CastMember[] | null, id: string) {
  return withMember(cast, id, (member) => ({ ...member, isSpeaking: false }));
}

export function likesNews(
  cast: readonly CastMember[] | null,
  changes: readonly CastChange[],
): string | null {
  const news = changes.flatMap(({ id, traits }) => {
    const known = cast?.find((member) => member.id === id);
    const now = traits.join(", ");
    if (!known || !now || now === known.traits.join(", ")) return [];
    return [`${nameOf(cast, id)} now talks about ${now}`];
  });
  return news.length > 0 ? `${capitalised(news.join("; "))}.` : null;
}

export function retoldCast(
  cast: readonly CastMember[] | null,
  changes: readonly CastChange[],
): readonly CastMember[] | null {
  return changes.reduce(
    (next, { id, persona, traits }) =>
      withMember(next, id, (member) => ({ ...member, persona, traits })),
    cast,
  );
}
