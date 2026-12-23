import { CALLOUTS } from "./calloutLayout.ts";
import type { CalloutKey, Placement } from "./calloutLayout.ts";

export const OUTPUT_RESTING = "Out · the next word";

function labelIn(box: HTMLElement, key: CalloutKey): HTMLElement | null {
  return box.querySelector<HTMLElement>(`.neuron-callout--${key}`);
}

export function showOutput(box: HTMLElement, word: string | null): void {
  const label = labelIn(box, "out");
  if (!label) return;
  label.textContent = word ? `Out · \u201c${word}\u201d` : OUTPUT_RESTING;
  label.classList.toggle("is-word", Boolean(word));
}

function set(element: Element | undefined, values: Readonly<Record<string, number>>): void {
  Object.entries(values).forEach(([name, value]) => element?.setAttribute(name, String(value)));
}

export type CalloutMood = {
  readonly isIncoming: boolean;
  readonly isFlashing: boolean;
};

export function showCallout(
  box: HTMLElement,
  key: CalloutKey,
  placement: Placement,
  mood: CalloutMood,
): void {
  const index = CALLOUTS.indexOf(key);
  const { anchor, end, isLeft, opacity } = placement;
  set(box.querySelectorAll("line")[index], { x1: anchor.x, y1: anchor.y, x2: end.x, y2: end.y });
  set(box.querySelectorAll("circle")[index], { cx: anchor.x, cy: anchor.y });
  const label = labelIn(box, key);
  if (!label) return;
  label.style.transform = `translate(${end.x + (isLeft ? -8 : 8)}px, ${end.y}px) translate(${isLeft ? "-100%" : "0"}, -50%)`;
  label.style.opacity = String(key === "in" && mood.isIncoming ? opacity * 0.2 : opacity);
  if (key === "in") label.classList.toggle("is-word", mood.isFlashing);
}
