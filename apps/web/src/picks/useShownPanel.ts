import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

const HEADER_ROOM = 84;
const HIDDEN_UNDER_HEADER = 70;
const LOW_ON_SCREEN = 0.6;

function bringIntoView(panel: HTMLElement): void {
  panel.querySelector("h2")?.focus({ preventScroll: true });
  const { top } = panel.getBoundingClientRect();
  const isOutOfSight = top < HIDDEN_UNDER_HEADER || top > window.innerHeight * LOW_ON_SCREEN;
  if (isOutOfSight) window.scrollBy({ top: top - HEADER_ROOM, behavior: "auto" });
}

export function useShownPanel(isShown: boolean, turn: number): RefObject<HTMLElement | null> {
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (isShown && turn > 0 && panel.current) bringIntoView(panel.current);
  }, [isShown, turn]);
  return panel;
}
