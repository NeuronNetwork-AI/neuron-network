import { blocked } from "../moderation/index.ts";
import { ProfileError } from "./refusals.ts";

export const NAME_MIN = 2;
export const NAME_MAX = 12;
export const TRAITS = ["kind", "shy", "clever", "silly", "sleepy", "bold", "happy"] as const;
export const TYPES = ["girl", "boy", "dog", "cat", "robot", "dragon", "bear"] as const;
const STORY_WORDS = new Set("narrator story reader readers guest guests friend friends system user assistant you he she it they we the and me my nobody everyone".split(" "));
const WORST_WORDS = ["hitler", "nazi", "porn", "bitch", "whore", "shit", "penis", "vagina"];
const LETTERS_ONLY = /^[A-Za-z]+$/;

export type CharacterSheet = { name: string; trait: string; type: string; love: string };
export type Character = CharacterSheet & { about: string };
export type WantedCharacter = { [Field in keyof CharacterSheet]?: unknown };
export type CharacterRules = { castNames: string[]; loves: string[] };

const isOneOf = (list: readonly string[], value: unknown): value is string => list.some((one) => one === value);
const capitalized = (lowercase: string): string => lowercase.charAt(0).toUpperCase() + lowercase.slice(1);

export const holdsWorstWord = (lowercase: string): boolean => WORST_WORDS.some((word) => lowercase.includes(word));
export const aboutOf = ({ trait, type, love }: Omit<CharacterSheet, "name">): string => `a ${trait} ${type} who loves ${love}`;
export const sheetOf = ({ name, trait, type, love }: CharacterSheet): CharacterSheet => ({ name, trait, type, love });
export const isSameCharacter = (a: CharacterSheet, b: CharacterSheet): boolean => a.name === b.name && a.trait === b.trait && a.type === b.type && a.love === b.love;

function cleanName(typed: unknown, castNames: string[]): string {
  const name = typeof typed === "string" ? typed.trim() : "";
  if (name.length < NAME_MIN || name.length > NAME_MAX) throw new ProfileError("name", `Give your character a name of ${NAME_MIN} to ${NAME_MAX} letters.`);
  if (!LETTERS_ONLY.test(name)) throw new ProfileError("name", "A name is letters only, with no spaces.");
  const lowercase = name.toLowerCase();
  if (castNames.some((taken) => taken.toLowerCase() === lowercase)) throw new ProfileError("taken", `${capitalized(lowercase)} is already in the story. Pick another name.`);
  if (STORY_WORDS.has(lowercase) || blocked(lowercase) || holdsWorstWord(lowercase)) throw new ProfileError("blocked", "That name can't go into the story. Try another one.");
  return capitalized(lowercase);
}

export function characterFrom({ name, trait, type, love }: WantedCharacter, { castNames, loves }: CharacterRules): Character {
  const cleaned = cleanName(name, castNames);
  if (!isOneOf(TRAITS, trait) || !isOneOf(TYPES, type) || !isOneOf(loves, love)) throw new ProfileError("sheet", "Pick one from each list.");
  return { name: cleaned, trait, type, love, about: aboutOf({ trait, type, love }) };
}
