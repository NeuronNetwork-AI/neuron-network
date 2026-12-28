import { add, cross, lerp3, norm, scale } from "../../math/vec3.ts";
import type { Vec3 } from "../../math/vec3.ts";
import type { Random } from "../random.ts";
import { spread } from "../random.ts";

export type Segment = {
  readonly from: Vec3;
  readonly to: Vec3;
  readonly radius: number;
  readonly reach: number;
  readonly isAxon: boolean;
};

export type Sprout = {
  readonly at: Vec3;
  readonly heading: Vec3;
  readonly radius: number;
  readonly reach: number;
  readonly forks: number;
};

export type Habit = {
  readonly length: number;
  readonly shorter: number;
  readonly wander: number;
  readonly pull: Vec3;
  readonly opening: number;
  readonly isAxon: boolean;
};

const STEP = 0.028;
const TAPER = 0.972;
const THINNEST = 0.0016;

const anyWay = (random: Random): Vec3 => [spread(random), spread(random), spread(random) * 0.6];

function turnedFrom(heading: Vec3, by: number, random: Random): Vec3 {
  const side = norm(cross(heading, anyWay(random)));
  return norm(add(scale(heading, Math.cos(by)), scale(side, Math.sin(by))));
}

function extend(sprout: Sprout, habit: Habit, random: Random) {
  const steps = Math.ceil((habit.length * (0.65 + 0.7 * random())) / STEP);
  const segments: Segment[] = [];
  let { at, heading, radius, reach } = sprout;
  for (let step = 0; step < steps; step += 1) {
    const swayed = add(heading, scale(anyWay(random), habit.wander));
    heading = norm(add(swayed, scale(habit.pull, 0.05)));
    const to = add(at, scale(heading, STEP));
    radius = Math.max(THINNEST, radius * TAPER);
    segments.push({ from: at, to, radius, reach, isAxon: habit.isAxon });
    at = to;
    reach += STEP;
  }
  return { segments, tip: { at, heading, radius, reach, forks: sprout.forks - 1 } };
}

export function grow(sprout: Sprout, habit: Habit, random: Random): Segment[] {
  const { segments, tip } = extend(sprout, habit, random);
  if (sprout.forks <= 0) return segments;
  const next = { ...habit, length: habit.length * habit.shorter };
  const wide = habit.opening * (0.6 + 0.8 * random());
  const heavier = 0.25 + 0.5 * random();
  const children = [
    { ...tip, heading: turnedFrom(tip.heading, wide * heavier, random), radius: tip.radius * 0.86 },
    {
      ...tip,
      heading: turnedFrom(tip.heading, -wide * (1 - heavier) - 0.15, random),
      radius: tip.radius * 0.7,
    },
  ];
  return [...segments, ...children.flatMap((child) => grow(child, next, random))];
}

export function pointAlong({ from, to }: Segment, share: number): Vec3 {
  return lerp3(from, to, share);
}

export function around({ from, to }: Segment, angle: number): Vec3 {
  const along = norm([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
  const side = norm(cross(along, Math.abs(along[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  const other = cross(along, side);
  return add(scale(side, Math.cos(angle)), scale(other, Math.sin(angle)));
}
