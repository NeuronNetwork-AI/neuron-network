import type { Points } from "./pointsDownload.ts";

export type Placed = {
  readonly front: number;
  readonly span: number;
  readonly n: number;
  readonly placed: number;
  readonly boost: number;
};

export function createPlacer(points: () => Points) {
  let front = -1;
  let last = 0;
  return (now: number, isStill: boolean): Placed => {
    const { got, cell, ended } = points();
    const span = cell * 0.12;
    const goal = ended ? got + span : got;
    const dt = last ? Math.min(now - last, 50) / 1000 : 0;
    last = now;
    if (front < 0 && got) front = ended ? goal : 0;
    if (isStill) front = goal;
    else if (front >= 0) front += (goal - front) * (1 - Math.exp(-dt * 5));
    if (goal - front < 1) front = goal;
    const placed = Math.max(1, Math.min(got, isStill ? got : front - span * 0.5));
    return {
      front: isStill ? 1e9 : Math.max(0, front),
      span,
      n: isStill ? got : cell,
      placed,
      boost: Math.min(5, Math.pow(cell / placed, 0.6)),
    };
  };
}
