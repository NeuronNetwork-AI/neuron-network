export function clamp(value: number, low = 0, high = 1): number {
  return Math.min(high, Math.max(low, value));
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function smoothCurve(q: number): number {
  return q * q * (3 - 2 * q);
}

export function smoothstep(from: number, to: number, x: number): number {
  return smoothCurve(clamp((x - from) / (to - from)));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
