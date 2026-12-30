import castFile from "./cast.json" with { type: "json" };

export type Speaker = { id: string; name: string; handle: string; color: string };
export type Character = Speaker & { pronoun: string; persona: string; about: string; loves: string[] };
export type TopicOf = Map<string, string>;
export type CastFile = { characters: Character[]; narrator: Speaker; topics: Record<string, string[]>; openings: string[]; narration: string[]; topicOf: TopicOf };

export function loadCast(): CastFile {
  const topicOf = new Map(Object.entries(castFile.topics).flatMap(([topic, words]) => words.map((word) => [word, topic] as const)));
  return { ...castFile, topicOf };
}
