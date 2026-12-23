import type { Character } from "../cast.ts";
import type { Guest } from "../ports.ts";
import type { LineKind } from "./line.ts";

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

type WithLikes = { likes: string[] };
type Named = { name: string };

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
