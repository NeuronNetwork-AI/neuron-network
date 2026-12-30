import type { AskRules } from "../feed/events.ts";
import { voiceName } from "../state/cast.ts";
import type { CastMember } from "../state/storyState.ts";

const DEFAULT_MAX = 100;

export function voiceAsked(voices: readonly CastMember[], chosen: string): string {
  const isThere = voices.some(({ id }) => id === chosen);
  return isThere ? chosen : (voices[0]?.id ?? "");
}

function prompt(voices: readonly CastMember[], to: string): string {
  if (to === "narrator") return "Tell the narrator what happens next";
  return `Ask ${voiceName(voices, to)} a question`;
}

export function askWords(asks: AskRules | null, voices: readonly CastMember[], to: string) {
  if (!asks) return { maxLength: DEFAULT_MAX };
  return { maxLength: asks.max, placeholder: prompt(voices, to) };
}
