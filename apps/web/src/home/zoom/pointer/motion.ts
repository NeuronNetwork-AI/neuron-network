import { clamp, smoothCurve } from "../../math/scalar.ts";
import type { Point } from "./anchor.ts";

const DRAW = [null, [0.6, 0.13], [1.62, 0.16], null, null] as const;
const RETRACT = [[0.44, 0.12], [1.44, 0.14], [2.38, 0.2], [3.12, 0.1], null] as const;
const LINE_PER_SECOND = 2.2;
const HANDED_OVER_PX = 40;

export type Motion = {
  step: number;
  lineStep: number;
  amount: number;
  marker: Point | null;
  offset: Point;
  lastTarget: Point | null;
  isInside: boolean;
  readonly eased: number[];
};

export function stillPointer(): Motion {
  return {
    step: -1,
    lineStep: -1,
    amount: 0,
    marker: null,
    offset: [0, 0],
    lastTarget: null,
    isInside: false,
    eased: [0, 1, 1, 0, 0],
  };
}

export function isHeld(motion: Motion, step: number): boolean {
  return motion.lineStep >= 0 && motion.lineStep !== step && motion.amount > 0.01;
}

type Aim = { readonly step: number; readonly target: Point | null; readonly dt: number };

export function aimMarker(motion: Motion, { step, target, dt }: Aim): void {
  motion.isInside = target !== null;
  if (!target) {
    motion.lastTarget = null;
    return;
  }
  const [tx, ty] = target;
  const [mx, my] = motion.marker ?? target;
  const last = motion.lastTarget;
  if (step !== motion.step) motion.offset = [0, 0];
  else if (last && Math.hypot(tx - last[0], ty - last[1]) > HANDED_OVER_PX) {
    motion.offset = [mx - tx, my - ty];
  }
  const k = Math.exp(-dt * 7.5);
  motion.offset = [motion.offset[0] * k, motion.offset[1] * k];
  motion.marker = [tx + motion.offset[0], ty + motion.offset[1]];
  motion.lastTarget = target;
}

export type Drawing = {
  readonly dt: number;
  readonly level: number;
  readonly visibility: number;
  readonly lineIn: number;
  readonly isHeld: boolean;
};

export type Line = {
  readonly amount: number;
  readonly markerOpacity: number;
  readonly startOpacity: number;
};

export function drawLine(motion: Motion, drawing: Drawing): Line {
  const { dt, level, visibility, lineIn } = drawing;
  const step = motion.lineStep;
  const was = motion.eased[step] ?? 0;
  const eased = was + (lineIn - was) * (1 - Math.exp(-dt * 7.5));
  motion.eased[step] = eased;
  const draw = DRAW[step];
  const scrolled = draw ? smoothCurve(clamp((level - draw[0]) / draw[1])) : 1;
  const lin = Math.min(visibility, eased, scrolled);
  const back = RETRACT[step];
  const retract = back ? smoothCurve(clamp((level - back[0]) / back[1])) : 0;
  const want = drawing.isHeld ? 0 : smoothCurve(clamp((lin - 0.15) / 0.85)) * (1 - retract);
  const most = LINE_PER_SECOND * Math.min(dt, 0.05);
  motion.amount += clamp(want - motion.amount, -most, most);
  const amount = motion.amount;
  return {
    amount,
    markerOpacity: smoothCurve(clamp((amount - 0.46) / 0.54)),
    startOpacity: drawing.isHeld ? smoothCurve(clamp(amount / 0.1)) : smoothCurve(clamp(lin / 0.4)),
  };
}
