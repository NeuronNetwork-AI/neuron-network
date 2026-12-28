import type { Vec3 } from "../../math/vec3.ts";
import { norm } from "../../math/vec3.ts";
import type { Random } from "../random.ts";
import { grow } from "./branches.ts";
import type { Habit, Segment, Sprout } from "./branches.ts";

const STILL: Vec3 = [0, 0, 0];

const BASAL: Habit = {
  length: 0.23,
  shorter: 0.96,
  wander: 0.26,
  pull: STILL,
  opening: 1.05,
  isAxon: false,
};
const APICAL: Habit = {
  ...BASAL,
  length: 0.36,
  shorter: 0.84,
  wander: 0.2,
  pull: [0.05, 0.5, 0],
  opening: 0.9,
};
const AXON: Habit = {
  length: 0.8,
  shorter: 0.7,
  wander: 0.13,
  pull: [-0.1, -0.6, 0],
  opening: 0.9,
  isAxon: true,
};

const BASAL_HEADINGS: readonly Vec3[] = [
  [-1, 0.32, 0.2],
  [-1, -0.35, -0.3],
  [-0.55, -1, 0.35],
  [0.4, -1, -0.25],
  [1, -0.55, 0.2],
  [1, 0.2, -0.35],
  [0.8, 0.8, 0.4],
  [-0.6, 0.9, -0.4],
];

function sprout(heading: Vec3, radius: number, forks: number): Sprout {
  const out = norm(heading);
  return {
    at: [out[0] * 0.03, out[1] * 0.04, out[2] * 0.03],
    heading: out,
    radius,
    reach: 0,
    forks,
  };
}

export function growNeuron(random: Random): Segment[] {
  const basal = BASAL_HEADINGS.flatMap((heading) => grow(sprout(heading, 0.012, 5), BASAL, random));
  const apical = grow(sprout([0.2, 1, 0.05], 0.02, 6), APICAL, random);
  const axon = grow(sprout([-0.1, -1, 0.1], 0.007, 3), AXON, random);
  return [...basal, ...apical, ...axon];
}
