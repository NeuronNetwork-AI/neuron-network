import { clipPoint } from "../../math/mat4.ts";
import type { Mat4 } from "../../math/mat4.ts";
import type { Vec3 } from "../../math/vec3.ts";
import { cellPos, OURS, slabPos, TARGET } from "../layout.ts";
import type { Scene } from "../scene.ts";

export type Size = { readonly width: number; readonly height: number };
export type Point = readonly [number, number];

export type View = {
  readonly vp: Mat4;
  readonly scene: Scene | null;
  readonly next: Scene | null;
};

export function onScreen(vp: Mat4, at: Vec3, { width, height }: Size): Point | null {
  const { x, y, w } = clipPoint(vp, at);
  if (w <= 1e-4) return null;
  return [((x / w) * 0.5 + 0.5) * width, (1 - ((y / w) * 0.5 + 0.5)) * height];
}

function ourFace(): Vec3 {
  const [x, y] = slabPos(OURS[0]);
  return [x, y, 0.006];
}

type Sight = { readonly step: number; readonly whole: number; readonly size: Size };

function onTransaction(view: View, { step, whole, size }: Sight): Point | null {
  const lit = () => onScreen(view.vp, cellPos(TARGET), size);
  if (step === 2 && whole === 0) {
    return (view.next && onScreen(view.next.vp, ourFace(), size)) || lit();
  }
  if (whole === 1) return onScreen(view.vp, ourFace(), size);
  if (step === 3 && whole === 2) {
    return view.scene?.kind === "step" ? onScreen(view.vp, view.scene.look, size) : null;
  }
  return null;
}

export function anchorFor(view: View, step: number, level: number, size: Size) {
  if (step === 4) return "math";
  const whole = level < 1 ? -1 : Math.min(2, Math.floor(level - 1));
  if (step === 0) return onScreen(view.vp, [0, 0, 0], size);
  if (step === 1 && whole <= 0) return onScreen(view.vp, cellPos(TARGET), size);
  if (step === 2 || step === 3) return onTransaction(view, { step, whole, size });
  return null;
}
