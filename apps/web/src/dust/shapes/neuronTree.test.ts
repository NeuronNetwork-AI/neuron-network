import { expect, it } from "vite-plus/test";
import type { Vec3 } from "../math/vec3.ts";
import { seeded } from "../random.ts";
import type { Segment } from "./branches.ts";
import { growNeuron } from "./neuronTree.ts";

const SEEDS = [1, 9, 40] as const;
const SHARPEST_TURN = 0.2;

const key = (at: Vec3) => at.join();
const reachOf = (at: Vec3) => Math.hypot(...at);

function turnBetween(before: Segment, after: Segment): number {
  const along = ({ from, to }: Segment) => to.at.map((end, axis) => end - (from.at[axis] ?? 0));
  const [a, b] = [along(before), along(after)];
  const dot = a.reduce((sum, value, axis) => sum + value * (b[axis] ?? 0), 0);
  return Math.acos(Math.min(1, dot / (Math.hypot(...a) * Math.hypot(...b))));
}

function joinsOf(segments: readonly Segment[]) {
  const endingAt = new Map(segments.map((segment) => [key(segment.to.at), segment]));
  return segments.map((after) => ({ after, before: endingAt.get(key(after.from.at)) }));
}

it.each(SEEDS)("bends gently everywhere, forks included (neuron %i)", (seed) => {
  const turns = joinsOf(growNeuron(seeded(seed))).flatMap(({ before, after }) =>
    before ? [turnBetween(before, after)] : [],
  );

  expect(turns.length).toBeGreaterThan(1000);
  expect(Math.max(...turns)).toBeLessThan(SHARPEST_TURN);
});

it.each(SEEDS)("grows every branch out of another or out of the body (neuron %i)", (seed) => {
  const loose = joinsOf(growNeuron(seeded(seed))).filter(({ before }) => !before);

  expect(loose).toHaveLength(7);
  expect(loose.every(({ after }) => reachOf(after.from.at) < 0.06)).toBe(true);
});

it.each(SEEDS)("lets the dust fade out at every tip (neuron %i)", (seed) => {
  const segments = growNeuron(seeded(seed));
  const starts = new Set(segments.map(({ from }) => key(from.at)));
  const tips = segments.filter(({ to }) => !starts.has(key(to.at)));

  expect(tips.length).toBeGreaterThan(30);
  expect(tips.every(({ to }) => to.light === 0)).toBe(true);
});
