import type { Vec3 } from "../math/vec3.ts";
import { norm, scale } from "../math/vec3.ts";
import type { Random } from "../random.ts";
import { lay, segmentsOf, sideOf, turned } from "./branches.ts";
import type { Habit, Segment, Sprout } from "./branches.ts";

type Plan = {
  readonly habit: Habit;
  readonly forks: number;
  readonly between: number;
  readonly last: number;
  readonly opening: number;
};

type Stem = {
  readonly habit: Habit;
  readonly length: number;
  readonly sides: readonly number[];
  readonly leaning: number;
  readonly thinner: number;
  readonly side: Plan;
};

const STILL: Vec3 = [0, 0, 0];
const NARROWER = 0.8;
const STOPS_EARLY = 0.28;
const FIRST_FORKS = 3;
const RALL = 2 / 3;

const DENDRITE: Habit = { wander: 0.13, outward: 0.012, pull: STILL, taper: 0.5, isAxon: false };
const TRUNK: Habit = { ...DENDRITE, wander: 0.1, pull: [0.003, 0.01, 0], taper: 0.35 };
const TUFT: Habit = { ...DENDRITE, pull: [0, 0.006, 0] };
const AXON: Habit = { ...DENDRITE, pull: [0, -0.014, 0], taper: 0, isAxon: true };

const BASAL: Plan = { habit: DENDRITE, forks: 4, between: 0.17, last: 0.5, opening: 1.15 };
const OBLIQUE: Plan = { habit: DENDRITE, forks: 2, between: 0.2, last: 0.42, opening: 0.95 };
const CROWN: Plan = { habit: TUFT, forks: 4, between: 0.15, last: 0.5, opening: 1.1 };
const COLLATERAL: Plan = { habit: AXON, forks: 1, between: 0.25, last: 0.45, opening: 0.9 };

const APICAL: Stem = {
  habit: TRUNK,
  length: 0.66,
  sides: [0.24, -0.38, -0.55, 0.66, -0.85],
  leaning: 1.05,
  thinner: 0.5,
  side: OBLIQUE,
};
const AXON_STEM: Stem = {
  habit: AXON,
  length: 1.5,
  sides: [-0.3, 0.42, -0.6],
  leaning: 1.3,
  thinner: 0.8,
  side: COLLATERAL,
};

const BASAL_HEADINGS: readonly Vec3[] = [
  [-1, 0.12, 0.45],
  [-0.7, -0.75, -0.4],
  [0.38, -1, 0.35],
  [1, -0.42, -0.5],
  [0.9, 0.42, 0.3],
];

function sprout(heading: Vec3, from: Vec3, radius: number): Sprout {
  const goal = norm(heading);
  return { at: from, heading: goal, goal, radius, reach: 0 };
}

const unevenly = (length: number, random: Random) => length * (0.55 + 0.9 * random());

function branch(from: Sprout, plan: Plan, random: Random): Segment[] {
  const { habit, opening } = plan;
  const isTired = plan.forks < FIRST_FORKS && random() < STOPS_EARLY;
  const forks = isTired ? 0 : plan.forks;
  const length = unevenly(forks > 0 ? plan.between : plan.last, random);
  const laid = lay(from, length, habit, random);
  const tip = laid.at(-1) ?? from;
  const own = segmentsOf(laid, habit.isAxon, forks === 0);
  if (forks === 0) return own;
  const next = { ...plan, forks: forks - 1, opening: opening * NARROWER };
  const wide = opening * (0.8 + 0.4 * random());
  const heavier = 0.5 + 0.22 * random();
  const side = scale(sideOf(tip.heading, random), random() < 0.5 ? 1 : -1);
  const thick = turned(tip, side, wide * (1 - heavier), heavier ** RALL);
  const thin = turned(tip, side, -wide * heavier, (1 - heavier) ** RALL);
  return [...own, ...branch(thick, next, random), ...branch(thin, next, random)];
}

function stem(from: Sprout, plan: Stem, random: Random) {
  const { habit, length, leaning, thinner } = plan;
  const laid = lay(from, length, habit, random);
  const sides = plan.sides.flatMap((share) => {
    const start = laid[Math.floor(Math.abs(share) * laid.length)] ?? from;
    const side = scale(sideOf(start.heading, random), Math.sign(share));
    return branch(turned(start, side, leaning, thinner), plan.side, random);
  });
  return { laid, sides, tip: laid.at(-1) ?? from };
}

export function growNeuron(random: Random): Segment[] {
  const basal = BASAL_HEADINGS.flatMap((heading) => {
    const from: Vec3 = [heading[0] * 0.022, -0.028 + heading[1] * 0.02, heading[2] * 0.02];
    return branch(sprout(heading, from, 0.0125), BASAL, random);
  });
  const trunk = stem(sprout([0.06, 1, 0.04], [0, 0.03, 0], 0.021), APICAL, random);
  const crown = branch(trunk.tip, CROWN, random);
  const axon = stem(sprout([-0.12, -1, 0.1], [0, -0.05, 0], 0.0032), AXON_STEM, random);
  return [
    ...basal,
    ...segmentsOf(trunk.laid, false, false),
    ...trunk.sides,
    ...crown,
    ...segmentsOf(axon.laid, true, true),
    ...axon.sides,
  ];
}
