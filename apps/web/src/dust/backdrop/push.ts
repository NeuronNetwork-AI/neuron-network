const SETTLES_MS = 170;
const CLOSE_ENOUGH = 0.0005;

export type Push = {
  readonly set: (next: number) => void;
  readonly isMoving: () => boolean;
  readonly step: (ms: number) => number;
};

export function createPush(): Push {
  let at = 0;
  let goal = 0;
  const isMoving = () => at !== goal;
  const step = (ms: number): number => {
    at += (goal - at) * (1 - Math.exp(-ms / SETTLES_MS));
    if (Math.abs(goal - at) < CLOSE_ENOUGH) at = goal;
    return at;
  };
  const set = (next: number): void => {
    goal = next;
  };
  return { set, isMoving, step };
}
