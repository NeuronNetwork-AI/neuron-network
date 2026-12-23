export const AT_REST = -9;
const TRAVEL_MS = 2200;
const SPENT = 1.15;

export function pulseAt(now: number, start: number): number {
  const progress = (now - start) / TRAVEL_MS;
  return progress >= 0 && progress <= SPENT ? -1.1 + 2.25 * progress : AT_REST;
}
