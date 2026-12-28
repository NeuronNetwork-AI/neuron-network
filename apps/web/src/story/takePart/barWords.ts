import type { GuestRules } from "../feed/events.ts";
import { characterOf, secondsUntilAgain, sendsIn } from "./barView.ts";
import type { BarState } from "./barState.ts";

const OWN_CHARACTER = "Add your own character to the story.";
const ASK_THE_CAST =
  "Ask Lily, Ben, Max or the narrator a question, and they answer on their next turn.";

export function closedWords(isTakingCharacters: boolean) {
  const free = "Connecting is free and moves no funds.";
  return isTakingCharacters
    ? { lede: OWN_CHARACTER, hint: `Connect a Solana wallet to make one. ${free}` }
    : { lede: ASK_THE_CAST, hint: `Connect a Solana wallet to ask one. ${free}` };
}

function changeHint(state: BarState, name: string): string {
  if (state.profile?.visit.isStaying) {
    return `Your wallet signs the change, and the new character takes ${name}'s place in the story.`;
  }
  return sendsIn(state)
    ? "Your wallet signs the change, and your character goes into the story."
    : "Your wallet signs the change, which is free.";
}

function hint(state: BarState, { nameMin, nameMax }: GuestRules): string {
  const size = `A name is ${nameMin} to ${nameMax} letters.`;
  const name = characterOf(state)?.name;
  if (!state.isEditing || name === undefined) {
    return `${size} After your wallet signs, the narrator introduces your character and one of the others welcomes it. It then stays in the story and keeps taking turns.`;
  }
  return `${size} ${changeHint(state, name)}`;
}

function sendLabel(state: BarState): string {
  if (state.isSaving) return "Waiting for your wallet";
  return sendsIn(state) ? "Add to the story" : "Save";
}

export function formWords(state: BarState) {
  const name = characterOf(state)?.name;
  return {
    lede: state.isEditing ? `Change ${name}.` : OWN_CHARACTER,
    send: sendLabel(state),
    hint: state.guests ? hint(state, state.guests) : "",
  };
}

function mineLabel(state: BarState, name: string): string {
  if (state.isSaving) return "Waiting for your wallet";
  const visit = state.profile?.visit.state;
  if (visit === "waiting") return `${name} is in line`;
  if (visit === "now") return `${name} is in the story`;
  return state.profile?.hasVisited ? `Send ${name} back in` : `Send ${name} into the story`;
}

export function mineButton(state: BarState) {
  const name = characterOf(state)?.name ?? "";
  const isAway = (state.profile?.visit.state ?? "idle") === "idle";
  return {
    label: mineLabel(state, name),
    isDisabled: state.isSaving || !isAway || secondsUntilAgain(state) > 0,
  };
}
