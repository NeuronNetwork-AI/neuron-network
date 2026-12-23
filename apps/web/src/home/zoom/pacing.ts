import { clamp, lerp } from "../math/scalar.ts";
import { KEYFRAMES } from "./keyframes.ts";

const LAST_LEVEL = 4;
const STIFFNESS = 7.5;

export function levelFor(scrolled: number): number {
  const after = KEYFRAMES.findIndex(([at], index) => index > 0 && scrolled <= at);
  const to = KEYFRAMES[after];
  const from = KEYFRAMES[after - 1];
  if (!to || !from) return LAST_LEVEL;
  return lerp(from[1], to[1], (scrolled - from[0]) / Math.max(1e-6, to[0] - from[0]));
}

export type Spring = { level: number; speed: number };

export function stepSpring(spring: Spring, target: number, dt: number): void {
  const w = STIFFNESS;
  spring.speed += (w * w * (target - spring.level) - 2 * w * spring.speed) * dt;
  spring.level += spring.speed * dt;
  if (Math.abs(target - spring.level) < 1e-4 && Math.abs(spring.speed) < 1e-4) {
    spring.level = target;
    spring.speed = 0;
  }
}

export type Box3 = { readonly top: number; readonly height: number };

export function scrolledThrough(section: Box3, pinHeight: number): number {
  return clamp((64 - section.top) / Math.max(1, section.height - pinHeight));
}
