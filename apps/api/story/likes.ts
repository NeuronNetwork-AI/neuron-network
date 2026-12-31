import type { TopicOf } from "./cast.ts";

const RECENT_LINES = 12;
const LINES_A_LIKE_LASTS = 24;
const MENTIONS_TO_LIKE = 2;
const LIKES_MAX = 2;

type Talker = { id: string; likes: string[]; lines: string[]; loves?: string[] };

export function topicsIn(text: string, topicOf: TopicOf): string[] {
  const words: string[] = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return [...new Set(words.flatMap((word) => topicOf.get(word) ?? []))];
}

function countTopics(lines: string[], topicOf: TopicOf): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) for (const topic of topicsIn(line, topicOf)) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  return counts;
}

export function updateLikes(cast: Talker[], topicOf: TopicOf): string[] {
  const sheets = cast.map((talker) => {
    const recent = countTopics(talker.lines.slice(-RECENT_LINES), topicOf);
    return { talker, recent, lasting: countTopics(talker.lines.slice(-LINES_A_LIKE_LASTS), topicOf), likes: [] as string[], wants: [] as string[] };
  });
  type Sheet = (typeof sheets)[number];
  const mentions = (sheet: Sheet, topic: string): number => sheet.recent.get(topic) ?? 0;
  const others = (sheet: Sheet): Sheet[] => sheets.filter((other) => other.talker.id !== sheet.talker.id);

  for (const sheet of sheets) {
    sheet.likes = sheet.talker.likes.filter((topic) => sheet.lasting.get(topic) && others(sheet).every((other) => mentions(other, topic) <= mentions(sheet, topic)));
    sheet.wants = [...sheet.recent]
      .filter(([topic, times]) => times >= MENTIONS_TO_LIKE && others(sheet).every((other) => mentions(other, topic) < mentions(sheet, topic)))
      .sort(([a, timesA], [b, timesB]) => timesB - timesA || a.localeCompare(b))
      .map(([topic]) => topic);
  }
  const taken = new Set(sheets.flatMap(({ likes, talker }) => [...likes, ...(talker.loves ?? [])]));
  for (let round = 0; round < LIKES_MAX; round++) {
    for (const { likes, wants } of [...sheets].sort((a, b) => a.likes.length - b.likes.length)) {
      const next = likes.length < LIKES_MAX ? wants.find((topic) => !taken.has(topic)) : undefined;
      if (next === undefined) continue;
      likes.push(next);
      taken.add(next);
    }
  }
  const changed = sheets.filter(({ talker, likes }) => likes.join() !== talker.likes.join());
  for (const { talker, likes } of sheets) talker.likes = likes;
  return changed.map(({ talker }) => talker.id);
}
