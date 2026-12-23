import { clamp, smoothstep } from "../math/scalar.ts";
import { TARGET } from "./layout.ts";
import type { ZoomData } from "./zoomData.ts";

const HAND_OVERS = [
  [0.6, 0.1],
  [1.62, 0.1],
  [2.66, 0.1],
  [3.9, 0.06],
] as const;

export const MATH_STEP = 4;

export function stepOn(level: number): number {
  return HAND_OVERS.filter(([at]) => level >= at).length;
}

export type StepLook = { readonly visibility: number; readonly shift: number };

export function stepLook(step: number, level: number): StepLook {
  const before = HAND_OVERS[step - 1];
  const after = HAND_OVERS[step];
  const arrived = before ? smoothstep(before[0], before[0] + before[1], level) : 1;
  const left = after ? smoothstep(after[0] - after[1], after[0], level) : 0;
  return {
    visibility: Math.min(arrived, 1 - left),
    shift: left > 0 ? -14 * left : 14 * (1 - arrived),
  };
}

export function linesDrawn(scrolled: number): number[] {
  return [
    clamp((scrolled * 0.80535 - 0.05) / 0.022),
    1,
    1,
    clamp((scrolled - 0.648) / 0.028),
    clamp((scrolled - 0.858) / 0.025),
  ];
}

export function landingGone(scrolled: number): number {
  return clamp((scrolled * 0.80535 - 0.006) / 0.024);
}

export function stepsShown(scrolled: number): number {
  return clamp((scrolled * 0.80535 - 0.032) / 0.028);
}

const counted = (n: number): string => Number(n).toLocaleString("en-US");

export function hudText(step: number, data: ZoomData, confirmed: number): string {
  const { blocks, math } = data;
  const [slot = 0, ours = 0] = blocks[TARGET % blocks.length] ?? [];
  const [newest = 0] = blocks[Math.max(0, Math.min(139, confirmed - 1))] ?? [];
  const texts = [
    "The model on Solana, fingerprint 9a1efbc0…e439c",
    `Block ${counted(newest)} confirmed, ${confirmed} of 140`,
    `Block ${counted(slot)}, ${ours} of the model's transactions`,
    "The model's parameters, as stored on Solana",
    `Layer 1, ${math.patch.length * (math.patch[0]?.length ?? 0)} of about 260,000 parameters`,
  ];
  return texts[step] ?? "";
}

export function hintText(level: number, isWide: boolean): string {
  if (level >= 0.3) return "";
  return isWide ? "Drag to spin, scroll to look inside" : "Scroll to look inside";
}
