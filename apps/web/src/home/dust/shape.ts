import type { Vec3 } from "../math/vec3.ts";
import { seeded } from "./random.ts";
import type { Random } from "./random.ts";

export const GRAINS_WIDE = 512;

export type Shape = {
  readonly place: Float32Array;
  readonly face: Float32Array;
  readonly ink: Float32Array;
};

export type Grain = {
  readonly at: Vec3;
  readonly face?: Vec3;
  readonly signal?: number;
  readonly order?: number;
  readonly color: Vec3;
  readonly light: number;
  readonly size?: number;
};

export type NextGrain = (random: Random) => Grain;

export type MakeShape = (count: number) => Shape;

export const PINK: Vec3 = [0.91, 0.55, 0.8];
export const VIOLET: Vec3 = [0.42, 0.28, 0.78];
export const BONE: Vec3 = [0.98, 0.95, 0.94];

const HAZE_EVERY = 4;
const HAZE_KIND = 10;
export const NO_SIGNAL = -5;
const TOWARDS_VIEWER: Vec3 = [0, 0, 1];

function writeGrain(shape: Shape, index: number, grain: Grain, order: number): void {
  const { at, face = TOWARDS_VIEWER, signal = NO_SIGNAL, color, light, size = 1 } = grain;
  shape.place.set([...at, signal], index * 4);
  shape.face.set([...face, grain.order ?? order], index * 4);
  shape.ink.set([color[0] * light, color[1] * light, color[2] * light, size], index * 4);
}

function hazeGrain(random: Random): Grain {
  const isNear = random() < 0.04;
  return {
    at: [random(), random(), random()],
    color: random() < 0.6 ? VIOLET : PINK,
    light: isNear ? 0.5 : 0.35 + 0.65 * random(),
    size: HAZE_KIND + (isNear ? 2.6 : 0.7 + 0.6 * random()),
  };
}

export function shapeOf(count: number, seed: number, next: NextGrain): Shape {
  const long = count * 4;
  const shape = {
    place: new Float32Array(long),
    face: new Float32Array(long),
    ink: new Float32Array(long),
  };
  const random = seeded(seed);
  const hazeRandom = seeded(7);
  for (let index = 0; index < count; index += 1) {
    const isHaze = index % HAZE_EVERY === 0;
    const grain = isHaze ? hazeGrain(hazeRandom) : next(random);
    writeGrain(shape, index, grain, random());
  }
  return shape;
}
