import { mulv } from "../math/mat3.ts";
import type { Mat3 } from "../math/mat3.ts";
import { clamp } from "../math/scalar.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { Anchors } from "../points/anchors.ts";

export type CalloutKey = keyof Anchors;

export const CALLOUTS = ["in", "math", "out"] as const;

export type Screen = {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly centreY: number;
  readonly rotation: Mat3;
};

export type Direction = { dx: number; dy: number };

export type Placement = {
  readonly anchor: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
  readonly isLeft: boolean;
  readonly opacity: number;
};

type Projected = { readonly x: number; readonly y: number; readonly z: number };

function project(screen: Screen, anchor: Vec3): Projected {
  const { width, height, scale, centreY, rotation } = screen;
  const [x, y, z] = mulv(rotation, anchor);
  const aspect = width / height;
  const viewX = aspect > 1 ? aspect : 1;
  const viewY = aspect > 1 ? 1 : 1 / aspect;
  const s = 1 / (2.8 - z);
  return {
    x: (((x * s * scale) / viewX) * 0.5 + 0.5) * width,
    y: (1 - ((y * s * scale) / viewY + centreY) * 0.5 - 0.5) * height,
    z,
  };
}

function outward(key: CalloutKey, at: Projected, soma: Projected) {
  if (key === "math") return { dx: 0.76, dy: -0.65, distance: 120 };
  const dx = at.x - soma.x;
  const dy = at.y - soma.y;
  const length = Math.hypot(dx, dy) || 1;
  return { dx: dx / length, dy: Math.min(dy, 0) / length, distance: 64 };
}

export function createCalloutLayout() {
  const smoothed = new Map<CalloutKey, Direction>();
  return (screen: Screen, anchors: Anchors, key: CalloutKey): Placement => {
    const soma = project(screen, anchors.math);
    const at = project(screen, anchors[key]);
    const { dx, dy, distance } = outward(key, at, soma);
    const was = smoothed.get(key) ?? { dx, dy };
    const next = { dx: was.dx + (dx - was.dx) * 0.12, dy: was.dy + (dy - was.dy) * 0.12 };
    smoothed.set(key, next);
    const length = Math.hypot(next.dx, next.dy) || 1;
    const ux = next.dx / length;
    const uy = next.dy / length;
    return {
      anchor: at,
      end: { x: at.x + ux * distance, y: at.y + uy * distance },
      isLeft: ux < -0.15,
      opacity: 0.35 + 0.65 * clamp((at.z + 0.6) / 0.9),
    };
  };
}
