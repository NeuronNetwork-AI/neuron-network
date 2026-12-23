import { blocked, undisguise } from "../moderation/index.ts";
import { holdsWorstWord } from "./character.ts";
import { ProfileError } from "./refusals.ts";

export const DISPLAY_MIN = 2;
export const DISPLAY_MAX = 20;
const OURS = ["neuron", "official", "admin", "support", "staff", "moderator", "narrator"];
const WORDS_JOINED_ONCE = /^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/;

export function displayNameFrom(typed: unknown): string | null {
  if (typed === undefined || typed === null) return null;
  const wrongLength = `A display name is ${DISPLAY_MIN} to ${DISPLAY_MAX} letters or numbers.`;
  if (typeof typed !== "string") throw new ProfileError("display", wrongLength);
  const name = typed.replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (name.length < DISPLAY_MIN || name.length > DISPLAY_MAX) throw new ProfileError("display", wrongLength);
  if (!WORDS_JOINED_ONCE.test(name)) throw new ProfileError("display", "Use letters and numbers, with single spaces, hyphens or underscores between them.");
  const words = undisguise(name);
  const runTogether = words.replace(/[ _-]/g, "");
  if (OURS.some((ours) => runTogether.includes(ours)) || blocked(words) || blocked(runTogether) || holdsWorstWord(runTogether)) throw new ProfileError("blocked", "That name can't be used here. Try another one.");
  return name;
}
