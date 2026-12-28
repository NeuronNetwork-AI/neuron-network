export function clamp(value: number, low = 0, high = 1): number {
  return Math.min(high, Math.max(low, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
