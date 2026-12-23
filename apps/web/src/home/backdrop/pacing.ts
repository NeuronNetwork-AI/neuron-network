export type Pace = { quality: number; slow: number; last: number };

const SLOW_FRAME_MS = 28;
const SLOW_STRETCH = 45;
const LOWEST_QUALITY = 0.4;

export function keepPace(pace: Pace, now: number): void {
  if (pace.last && now - pace.last > SLOW_FRAME_MS) pace.slow += 1;
  else pace.slow = Math.max(0, pace.slow - 1);
  if (pace.slow > SLOW_STRETCH && pace.quality > LOWEST_QUALITY) {
    pace.quality = Math.max(LOWEST_QUALITY, pace.quality * 0.75);
    pace.slow = 0;
  }
  pace.last = now;
}

export function heroAmount(heroBottom: number, viewportHeight: number): number {
  const height = viewportHeight || 1;
  return Math.max(0, Math.min(1, (heroBottom - 0.4 * height) / (0.6 * height)));
}

export function canvasSize(clientWidth: number, clientHeight: number, scale: number) {
  const w = Math.max(1, Math.min(3840, Math.round(clientWidth * scale)));
  const h = Math.max(1, Math.round((clientHeight / Math.max(1, clientWidth)) * w));
  return { w, h };
}
