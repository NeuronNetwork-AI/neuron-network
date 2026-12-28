import { clamp, lerp } from "../math/scalar.ts";
import { add, cross, lerp3, norm, scale } from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import { seeded, spread } from "../random.ts";
import type { Random } from "../random.ts";
import { BONE, NO_SIGNAL, PINK, shapeOf } from "../shape.ts";
import type { Grain, MakeShape } from "../shape.ts";
import type { Knot as Spot, Segment } from "./branches.ts";
import { growNeuron } from "./neuronTree.ts";

const TAU = 2 * Math.PI;
const FURTHEST = 1.8;
const SOMA: Vec3 = [0.052, 0.085, 0.048];
const MAUVE: Vec3 = [0.56, 0.36, 0.68];
const FLARE = { wide: 0.02, gone: 0.06 };
const LEAST_DUST = 0.0035;

const thicknessAt = ({ radius, reach }: Spot) =>
  radius + FLARE.wide * Math.exp(-reach / FLARE.gone);

function spotOn({ from, to }: Segment, share: number): Spot {
  return {
    at: lerp3(from.at, to.at, share),
    radius: lerp(from.radius, to.radius, share),
    reach: lerp(from.reach, to.reach, share),
    light: lerp(from.light, to.light, share),
  };
}

function colorAt(reach: number): Vec3 {
  const far = clamp(reach / 1.2);
  return far < 0.35 ? lerp3(BONE, PINK, far / 0.35) : lerp3(PINK, MAUVE, clamp((far - 0.35) / 0.5));
}

function pickerOf(segments: readonly Segment[]) {
  let total = 0;
  const upTo = segments.map(({ from }) => (total += thicknessAt(from) + LEAST_DUST));
  return (random: Random): Segment | undefined => {
    const wanted = random() * total;
    let [low, high] = [0, upTo.length - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((upTo[middle] ?? 0) < wanted) low = middle + 1;
      else high = middle;
    }
    return segments[low];
  };
}

function around({ from, to }: Segment, angle: number): Vec3 {
  const along = norm(add(to.at, scale(from.at, -1)));
  const side = norm(cross(along, Math.abs(along[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  return add(scale(side, Math.cos(angle)), scale(cross(along, side), Math.sin(angle)));
}

function somaGrain(random: Random): Grain {
  const up = 1 - 2 * random();
  const angle = TAU * random();
  const wide = Math.sqrt(1 - up * up) * (1 - 0.28 * up);
  const face: Vec3 = [wide * Math.cos(angle), up, wide * Math.sin(angle)];
  const depth = Math.cbrt(random()) * (1 + 0.07 * spread(random));
  const at: Vec3 = [
    face[0] * SOMA[0] * depth,
    face[1] * SOMA[1] * depth,
    face[2] * SOMA[2] * depth,
  ];
  return {
    at,
    face,
    signal: 0,
    color: lerp3(BONE, PINK, 0.45),
    light: 0.3 + 0.35 * random(),
    size: 0.9,
  };
}

function liftOf(random: Random): number {
  const pick = random();
  if (pick < 0.8) return 0;
  if (pick < 0.93) return 0.003 + 0.01 * random();
  return 0.02 + 0.12 * random() * random();
}

function branchGrain(segment: Segment, random: Random): Grain {
  const spot = spotOn(segment, random());
  const face = around(segment, TAU * random());
  const lift = liftOf(random);
  const far = clamp(spot.reach / FURTHEST);
  return {
    at: add(spot.at, scale(face, thicknessAt(spot) * Math.sqrt(random()) + lift)),
    face,
    signal: segment.isAxon ? far : -far,
    order: far,
    color: colorAt(spot.reach),
    light: spot.light * (lift > 0.02 ? 0.25 : 0.7 + 0.75 * random()),
    size: lift > 0.02 ? 0.8 : 1,
  };
}

const FAR_CELLS = [
  { shift: [-2.9, 0.75, -1.5], size: 0.62 },
  { shift: [1.35, 1.15, -1.9], size: 0.7 },
  { shift: [-1.55, -1.25, -1.2], size: 0.5 },
] as const;

function farCell(grain: Grain, random: Random): Grain {
  const cell = FAR_CELLS[Math.floor(random() * FAR_CELLS.length)] ?? FAR_CELLS[0];
  const at = add(scale(grain.at, cell.size), cell.shift);
  return { ...grain, at, signal: NO_SIGNAL, color: MAUVE, light: grain.light * 1.5 };
}

export const neuronShape: MakeShape = (count) => {
  const pick = pickerOf(growNeuron(seeded(9)));
  return shapeOf(count, 5, (random) => {
    const segment = random() < 0.05 ? undefined : pick(random);
    const grain = segment ? branchGrain(segment, random) : somaGrain(random);
    return random() < 0.2 ? farCell(grain, random) : grain;
  });
};
