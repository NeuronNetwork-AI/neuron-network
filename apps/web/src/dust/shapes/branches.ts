import { add, cross, lerp3, norm, scale } from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import { spread } from "../random.ts";
import type { Random } from "../random.ts";

export type Sprout = {
  readonly at: Vec3;
  readonly heading: Vec3;
  readonly goal: Vec3;
  readonly radius: number;
  readonly reach: number;
};

export type Habit = {
  readonly wander: number;
  readonly outward: number;
  readonly pull: Vec3;
  readonly taper: number;
  readonly isAxon: boolean;
};

export type Knot = Pick<Sprout, "at" | "radius" | "reach"> & { readonly light: number };

export type Segment = { readonly from: Knot; readonly to: Knot; readonly isAxon: boolean };

const STEP = 0.016;
const BEND = 0.14;
const DEPTH = 0.8;
const MEMORY = 0.94;
const THINNEST = 0.0015;
const FADES_FROM = 0.45;

const anyWay = (random: Random): Vec3 => [spread(random), spread(random), spread(random) * DEPTH];

export function lay(sprout: Sprout, length: number, habit: Habit, random: Random): Sprout[] {
  const laid = [sprout];
  let now = sprout;
  let sway = scale(anyWay(random), habit.wander);
  for (let gone = 0; gone < length; gone += STEP) {
    sway = add(scale(sway, MEMORY), scale(anyWay(random), habit.wander * (1 - MEMORY)));
    const drawn = add(scale(norm(now.at), habit.outward), habit.pull);
    const goal = norm(add(now.goal, add(sway, drawn)));
    const heading = norm(lerp3(now.heading, goal, BEND));
    now = {
      at: add(now.at, scale(heading, STEP)),
      heading,
      goal,
      radius: Math.max(THINNEST, now.radius * (1 - habit.taper * STEP)),
      reach: now.reach + STEP,
    };
    laid.push(now);
  }
  return laid;
}

function lightAt(share: number): number {
  const past = Math.max(0, (share - FADES_FROM) / (1 - FADES_FROM));
  return 1 - past * past * (3 - 2 * past);
}

export function segmentsOf(laid: readonly Sprout[], isAxon: boolean, isLast: boolean): Segment[] {
  const knots = laid.map(({ at, radius, reach }, index): Knot => {
    const light = isLast ? lightAt(index / (laid.length - 1)) : 1;
    return { at, radius, reach, light };
  });
  return knots.slice(1).map((to, index) => ({ from: knots[index] ?? to, to, isAxon }));
}

export function sideOf(heading: Vec3, random: Random): Vec3 {
  const facingUs: Vec3 = [0.8 * spread(random), 0.8 * spread(random), 1];
  return norm(cross(heading, facingUs));
}

export function turned(from: Sprout, side: Vec3, by: number, thinner: number): Sprout {
  const goal = norm(add(scale(from.heading, Math.cos(by)), scale(side, Math.sin(by))));
  return { ...from, goal, radius: from.radius * thinner };
}
