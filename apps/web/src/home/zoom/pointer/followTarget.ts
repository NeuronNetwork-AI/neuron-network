import type { View } from "./anchor.ts";
import { aimMarker, drawLine, isHeld, stillPointer } from "./motion.ts";
import { paintLine, paintRoute } from "./paint.ts";
import { targetInside } from "./target.ts";
import type { ZoomParts, Words } from "../zoomParts.ts";

export type PointerMoment = {
  readonly now: number;
  readonly view: View;
  readonly step: number;
  readonly level: number;
  readonly visibilities: readonly number[];
  readonly lines: readonly number[];
};

type Pointer = {
  readonly parts: ZoomParts;
  readonly words: Words;
  readonly pin: HTMLElement;
  readonly motion: ReturnType<typeof stillPointer>;
  prev: number;
};

function aim({ parts, pin, motion }: Pointer, moment: PointerMoment, dt: number): void {
  const step = motion.lineStep;
  const sought = { view: moment.view, step, level: moment.level };
  const frame = {
    pin: pin.getBoundingClientRect(),
    canvas: parts.canvas.getBoundingClientRect(),
    math: parts.math,
  };
  aimMarker(motion, { step, target: targetInside(sought, frame, parts.canvas), dt });
}

function number({ parts, motion }: Pointer, step: number): void {
  motion.step = step;
  const text = parts.pointer.querySelector("text");
  if (text) text.textContent = String(step + 1);
}

function route({ parts, words, pin, motion }: Pointer, step: number): void {
  if (!motion.marker) return;
  const isWide = parts.section.classList.contains("is-wide");
  const label = words.steps[step]?.querySelector(".zoom__n span:last-child") ?? null;
  paintRoute(parts.pointer, {
    marker: motion.marker,
    label: isWide ? label : null,
    column: words.stepList,
    pin: pin.getBoundingClientRect(),
  });
}

function follow(pointer: Pointer, moment: PointerMoment): void {
  const { words, motion, parts } = pointer;
  const shown = parseFloat(words.stepList?.style.opacity || "0");
  const opacity = words.stepList ? shown : 1;
  const dt = pointer.prev ? Math.min(0.05, (moment.now - pointer.prev) / 1000) : 1;
  pointer.prev = moment.now;
  const held = isHeld(motion, moment.step);
  if (!held) motion.lineStep = moment.step;
  const step = motion.lineStep;
  if (!held) aim(pointer, moment, dt);
  if (step !== motion.step) number(pointer, step);
  const line = drawLine(motion, {
    dt,
    level: moment.level,
    visibility: moment.visibilities[step] || 0,
    lineIn: moment.lines[step] ?? 0,
    isHeld: held,
  });
  paintLine(parts.pointer, line, motion.isInside && opacity > 0.05 ? opacity : 0);
  route(pointer, step);
}

export function createPointer(parts: ZoomParts, words: Words) {
  const pin = parts.stage.parentElement ?? parts.stage;
  const pointer = { parts, words, pin, motion: stillPointer(), prev: 0 };
  return (moment: PointerMoment): void => follow(pointer, moment);
}
