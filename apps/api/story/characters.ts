import castFile from "./cast.json" with { type: "json" };
import type { Guest } from "./ports.ts";

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

export type Speaker = { id: string; name: string; handle: string; color: string };
export type Character = Speaker & { pronoun: string; persona: string; about: string; loves: string[] };
export type TopicOf = Map<string, string>;
export type CastFile = { characters: Character[]; narrator: Speaker; topics: Record<string, string[]>; openings: string[]; narration: string[]; topicOf: TopicOf };
export type LineKind = "speech" | "narration";

type WithLikes = { likes: string[] };
type Talker = WithLikes & { id: string; lines: string[]; loves?: string[] };
type Named = { name: string };

export function loadCast(): CastFile {
  const topicOf = new Map(Object.entries(castFile.topics).flatMap(([topic, words]) => words.map((word) => [word, topic] as const)));
  return { ...castFile, topicOf };
}

export function topicsIn(text: string, topicOf: TopicOf): string[] {
  const words: string[] = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return [...new Set(words.flatMap((word) => topicOf.get(word) ?? []))];
}

function countTopics(lines: string[], topicOf: TopicOf): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) for (const topic of topicsIn(line, topicOf)) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  return counts;
}

const RECENT_LINES = 12;
const LINES_A_LIKE_LASTS = 24;
const MENTIONS_TO_LIKE = 2;
const LIKES_MAX = 2;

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

const listed = (words: string[]): string => (words.length === 1 ? words.join() : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const inWords = (count: number): string => NUMBERS[count] ?? String(count);

export function storyPersona({ persona, pronoun, likes }: WithLikes & Pick<Character, "persona" | "pronoun">): string {
  return likes.length ? `${persona} ${pronoun} also liked ${listed(likes)}.` : persona;
}

export function storyIntro(cast: (WithLikes & Pick<Character, "name" | "persona" | "pronoun">)[]): string {
  return `Once upon a time, there were ${inWords(cast.length)} friends: ${listed(cast.map(({ name }) => name))}. ${cast.map(storyPersona).join(" ")}`;
}

const OPENINGS_STEP = 7;
const commonFactor = (a: number, b: number): number => (b ? commonFactor(b, a % b) : a);

export function chapterOpening(openings: string[], chapter: number, seed: number): string | null {
  const count = openings.length;
  if (chapter < 2 || !count) return null;
  let step = OPENINGS_STEP;
  while (commonFactor(step, count) !== 1) step += 1;
  return openings[(((seed % count) + (chapter - 2) * step) % count + count) % count] ?? null;
}

export function chatSystem(cast: Pick<Character, "name" | "about">[]): string {
  const friends = cast.map(({ name, about }) => `${name}, ${about}`);
  const all = friends.length > 1 ? `${friends.slice(0, -1).join("; ")}; and ${friends.at(-1)}` : friends[0];
  return `You write a children's story about ${inWords(cast.length)} friends: ${all}. Each answer is one or two short sentences that move the story along. Something new happens in every answer.`;
}

export function chapterAsk(cast: (WithLikes & Named)[], opening: string | null, sofar: string | null = null, guests: Guest[] = []): string {
  const talks = [...cast.filter(({ likes }) => likes.length).map(({ name, likes }) => ({ name, about: listed(likes) })), ...guests.map(({ name, love }) => ({ name, about: love }))];
  const keen = talks.map(({ name, about }, i) => (i === 0 ? `${name} keeps talking about ${about}` : `${name} about ${about}`));
  const aside = keen.length ? ` (${keen.length > 1 ? `${keen.slice(0, -1).join(", ")}, and ${keen.at(-1)}` : keen[0]}.)` : "";
  const along = guests.length ? ` with ${listed(guests.map(({ name, trait, type }) => `${name} the ${trait} ${type}`))}` : "";
  const friends = `the ${inWords(cast.length)} friends went out to play`;
  if (sofar) return `The story so far: ${sofar} The story goes on: ${opening || "Later,"} ${friends} again${along}.${aside} What happens next?`;
  return `The story begins: ${opening || "Once upon a time,"} ${friends}${along}.${aside} What happens first?`;
}

export function turnAsk(kind: LineKind, who: Named, to: Named, narration: string[] = ["What happens next?"], n = 0): string {
  return kind === "narration" ? String(narration[n % narration.length]) : `What does ${who.name} say to ${to.name}?`;
}

export function readerAsk(kind: LineKind, who: Named, text: string): string {
  const said = /[.!?]$/.test(text) ? text : `${text}.`;
  return kind === "narration"
    ? `A reader of the story says: "${said}" What happens next? Describe what they do, not what they say.`
    : `A reader of the story asks ${who.name}: "${said}" What does ${who.name} say?`;
}

export function guestArrives({ name, about, type }: Guest): string {
  return `A new friend comes to play: ${name}, ${about}. What does ${name} the ${type} do? Describe what they do, not what they say.`;
}

export function guestSays({ name, about, love }: Guest, to: Named, again = false): string {
  return `${again ? `${name}, ${about}, is playing with the friends. ` : ""}${name} says hello to ${to.name}. What does ${name} say about ${love}?`;
}

export const guestAnswered = (who: Named, { name }: Guest): string => `What does ${who.name} say to welcome ${name}?`;

export const guestTalks = ({ name, type }: Guest, to: Named): string => `What does ${name} the ${type} say to ${to.name}?`;

export type CutLine = { line: string; keep: number };
const NO_LINE: CutLine = { line: "", keep: 0 };
const SENTENCES_MAX = 2;

function sentenceEnd(text: string, max: number): number {
  let sentences = 0;
  let end = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") return end;
    if (/[.!?]/.test(text.charAt(i)) && (i + 1 === text.length || /[\s"]/.test(text.charAt(i + 1)))) {
      sentences += 1;
      end = i + 1;
      if (sentences === max) return end;
    }
  }
  return end;
}

const tidy = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/[,;:]$/, ".");

function quoted(raw: string, open: number, ended: boolean): CutLine {
  const start = open + 1;
  const close = raw.indexOf('"', start);
  const inner = raw.slice(start, close < 0 ? raw.length : close);
  const cut = sentenceEnd(inner, SENTENCES_MAX);
  if (close >= 0 && (cut < 0 || cut >= inner.trimEnd().length || sentenceEnd(inner, SENTENCES_MAX + 1) === cut)) {
    const rest = raw.slice(close + 1);
    const end = sentenceEnd(rest, 1);
    const nextQuote = rest.indexOf('"');
    const line = tidy(inner);
    return line ? { line, keep: close + 1 + (end >= 0 && (nextQuote < 0 || end <= nextQuote) ? end : 0) } : NO_LINE;
  }
  if (cut < 0) return close < 0 && ended && tidy(inner) ? { line: tidy(inner), keep: raw.length } : NO_LINE;
  return { line: tidy(inner.slice(0, cut)), keep: start + cut };
}

function speech(raw: string, name: string, ended: boolean): CutLine {
  const open = raw.indexOf('"');
  if (open >= 0) return quoted(raw, open, ended);
  const [lead] = raw.match(new RegExp(`^\\s*${name}( (said|says|replied|asked|exclaimed|shouted))?[,:]\\s*`, "i")) ?? [];
  if (lead === undefined) return NO_LINE;
  const body = raw.slice(lead.length);
  const cut = sentenceEnd(body, SENTENCES_MAX);
  if (cut < 0) return ended && tidy(body) ? { line: tidy(body), keep: raw.length } : NO_LINE;
  return { line: tidy(body.slice(0, cut)), keep: lead.length + cut };
}

function narration(raw: string, ended: boolean): CutLine {
  const quote = raw.indexOf('"');
  const text = quote < 0 ? raw : raw.slice(0, quote);
  if (/^\s*(the story|this story|so,|\w+:)/i.test(text)) return NO_LINE;
  const cut = sentenceEnd(text, SENTENCES_MAX);
  if (cut < 0) return quote < 0 && ended && tidy(text) && !text.includes("\n") ? { line: tidy(text), keep: text.length } : NO_LINE;
  return { line: tidy(text.slice(0, cut)), keep: cut };
}

export const chatLine = (raw: string, kind: LineKind, name: string, ended: boolean): CutLine => (kind === "speech" ? speech(raw, name, ended) : narration(raw, ended));

const ECHO_SHARE = 0.8;
const ECHO_WORDS_MIN = 4;
const COPY_WORDS_MIN = 6;
const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z']+/g) ?? [];
const openingOf = (text: string): string => wordsOf(text).slice(0, ECHO_WORDS_MIN).join(" ");

export function isEcho(line: string, recent: string[]): boolean {
  const said = new Set(wordsOf(line));
  if (said.size < ECHO_WORDS_MIN) return false;
  const sentences = line.split(/(?<=[.!?])\s+/).map((sentence) => new Set(wordsOf(sentence)));
  const copyable = [said, ...sentences].filter(({ size }) => size >= COPY_WORDS_MIN);
  const shared = (words: Set<string>, before: Set<string>): number => [...words].filter((word) => before.has(word)).length;
  return recent.some((earlier) => {
    const before = new Set(wordsOf(earlier));
    if (before.size < ECHO_WORDS_MIN) return false;
    const both = shared(said, before);
    return (
      both / (said.size + before.size - both) >= ECHO_SHARE ||
      copyable.some((words) => shared(words, before) / words.size >= ECHO_SHARE) ||
      openingOf(earlier) === openingOf(line)
    );
  });
}
