import { characterNews } from "./characterNews.ts";
import type { BarState, Mode } from "./barState.ts";
import { quietly } from "./note.ts";
import type { Note } from "./note.ts";

export function modeOf({ guests, asks, chosen }: BarState): Mode {
  if (guests && asks) return chosen;
  return guests ? "character" : "ask";
}

export const isOpen = ({ guests, asks }: BarState): boolean => guests !== null || asks !== null;

export const characterOf = ({ profile }: BarState) => profile?.character ?? null;

const visitStateOf = ({ profile }: BarState) => profile?.visit.state ?? "idle";

export const secondsUntilAgain = ({ againAt, now }: BarState): number =>
  Math.max(0, Math.ceil((againAt - now) / 1000));

export function sendsIn(state: BarState): boolean {
  if (!characterOf(state) || state.profile?.visit.isStaying) return true;
  return visitStateOf(state) === "idle" && secondsUntilAgain(state) === 0;
}

export function isFormShown(state: BarState): boolean {
  if (!state.me || modeOf(state) !== "character") return false;
  return !characterOf(state) || state.isEditing;
}

export const isMineShown = (state: BarState): boolean =>
  Boolean(state.me && characterOf(state)) && modeOf(state) === "character" && !state.isEditing;

export const isAskShown = (state: BarState): boolean =>
  state.me !== null && modeOf(state) === "ask";

export function canChange(state: BarState): boolean {
  if (!isMineShown(state)) return false;
  return visitStateOf(state) === "idle" || Boolean(state.profile?.visit.isStaying);
}

export function switchLabel(state: BarState): string {
  if (modeOf(state) === "character") return "Ask the cast a question";
  const character = characterOf(state);
  return character ? `Back to ${character.name}` : "Back to your character";
}

function characterNote(state: BarState, origin: string): Note {
  if (state.isSaving) return state.savingNote;
  const isTold = Boolean(state.trouble) || visitStateOf(state) !== "waiting";
  if (state.trouble) return { parts: [state.trouble], isTold };
  const isEditingForm = isFormShown(state) && state.isEditing;
  const news = isEditingForm ? [] : characterNews(state.profile, secondsUntilAgain(state), origin);
  return { ...quietly(...news), isTold };
}

export function shownNote(state: BarState, origin: string): Note {
  if (!state.me) return state.connectNote;
  return modeOf(state) === "ask" ? state.askNote : characterNote(state, origin);
}
