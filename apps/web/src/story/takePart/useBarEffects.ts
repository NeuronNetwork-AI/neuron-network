import { createRef, useEffect, useState } from "react";
import type { RefObject } from "react";
import type { BarDesk } from "./BarDesk.ts";
import type { BarState } from "./barState.ts";
import { isAskShown, isFormShown, isOpen } from "./barView.ts";
import { mineButton } from "./barWords.ts";
import { chosenAtRandom } from "./choices.ts";
import { refreshMyCharacter } from "./loadProfile.ts";

const REFRESH_MS = 10_000;

export type BarRefs = {
  readonly connect: RefObject<HTMLButtonElement | null>;
  readonly name: RefObject<HTMLInputElement | null>;
  readonly question: RefObject<HTMLInputElement | null>;
  readonly send: RefObject<HTMLButtonElement | null>;
};

const newRefs = (): BarRefs => ({
  connect: createRef<HTMLButtonElement>(),
  name: createRef<HTMLInputElement>(),
  question: createRef<HTMLInputElement>(),
  send: createRef<HTMLButtonElement>(),
});

export function useBarRefs(): BarRefs {
  const [refs] = useState(newRefs);
  return refs;
}

function focusTarget(state: BarState, refs: BarRefs) {
  if (!state.me) return refs.connect;
  if (isFormShown(state)) return refs.name;
  if (isAskShown(state)) return refs.question;
  return mineButton(state).isDisabled ? null : refs.send;
}

function useFocusRequests(desk: BarDesk, { focusTurn }: BarState, refs: BarRefs): void {
  useEffect(() => {
    const state = desk.state();
    if (focusTurn === 0 || !isOpen(state)) return;
    focusTarget(state, refs)?.current?.focus();
  }, [desk, focusTurn, refs]);
}

export function useBarEffects(desk: BarDesk, state: BarState, refs: BarRefs): void {
  useFocusRequests(desk, state, refs);
  const rulesToPick = isFormShown(state) && !state.choices ? state.guests : null;
  useEffect(() => {
    if (rulesToPick) desk.change({ choices: chosenAtRandom(rulesToPick, Math.random) });
  }, [desk, rulesToPick]);
  useEffect(() => {
    const timer = setInterval(() => refreshMyCharacter(desk), REFRESH_MS);
    return () => clearInterval(timer);
  }, [desk]);
}
