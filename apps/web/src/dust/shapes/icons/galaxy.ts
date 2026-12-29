import { lerp3, turned } from "../../math/vec3.ts";
import type { Vec3 } from "../../math/vec3.ts";
import { spread } from "../../random.ts";
import type { Random } from "../../random.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../../shape.ts";
import type { Grain, MakeShape } from "../../shape.ts";

const ARMS = 2;
const WOUND = 5.4;
const CORE_SHARE = 0.12;
const HAZE_SHARE = 0.3;
const STAR_SHARE = 0.025;
const LEAN: Vec3 = [0, 0.85, 0.3];

function coreGrain(random: Random): Grain {
  const out = 0.2 * random() ** 1.3;
  const angle = 2 * Math.PI * random();
  const flat: Vec3 = [out * Math.cos(angle), out * Math.sin(angle), 0.09 * spread(random)];
  return {
    at: turned(flat, LEAN),
    signal: out,
    order: out,
    color: lerp3(BONE, PINK, out * 3),
    light: 0.3 + 0.4 * random(),
  };
}

function angleAt(out: number, random: Random): number {
  if (random() < HAZE_SHARE) return 2 * Math.PI * random();
  const arm = (2 * Math.PI * Math.floor(random() * ARMS)) / ARMS;
  return arm - WOUND * Math.sqrt(out) + 0.62 * spread(random);
}

function armGrain(random: Random): Grain {
  const out = 0.1 + 0.95 * random() ** 0.75;
  const angle = angleAt(out, random);
  const height = 0.05 * (1.1 - out) * spread(random);
  const isStar = random() < STAR_SHARE;
  return {
    at: turned([out * Math.cos(angle), out * Math.sin(angle), height], LEAN),
    signal: out,
    order: out,
    color: isStar ? BONE : lerp3(PINK, VIOLET, Math.min(1, 1.1 * out * random() + 0.5 * out)),
    light: (1.4 - out) * (0.5 + 0.9 * random()),
    size: isStar ? 1.8 : 1,
  };
}

export const galaxy: MakeShape = (count) =>
  shapeOf(count, 101, (random) => (random() < CORE_SHARE ? coreGrain(random) : armGrain(random)));
