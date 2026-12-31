import type { Vec3 } from "./math/vec3.ts";
import { seeded } from "./random.ts";
import type { Random } from "./random.ts";

export const GRAINS_WIDE = 512;

export type Shape = {
  readonly place: Float32Array<ArrayBuffer>;
  readonly face: Float32Array<ArrayBuffer>;
  readonly ink: Float32Array<ArrayBuffer>;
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

export const NO_SIGNAL = -5;
const TOWARDS_VIEWER: Vec3 = [0, 0, 1];

function writeGrain(shape: Shape, index: number, grain: Grain, order: number): void {
  const { at, face = TOWARDS_VIEWER, signal = NO_SIGNAL, color, light, size = 1 } = grain;
  const start = index * 4;
  for (let axis = 0; axis < 3; axis += 1) {
    shape.place[start + axis] = at[axis] ?? 0;
    shape.face[start + axis] = face[axis] ?? 0;
    shape.ink[start + axis] = (color[axis] ?? 0) * light;
  }
  shape.place[start + 3] = signal;
  shape.face[start + 3] = grain.order ?? order;
  shape.ink[start + 3] = size;
}

export function shapeOf(count: number, seed: number, next: NextGrain): Shape {
  const long = count * 4;
  const shape = {
    place: new Float32Array(long),
    face: new Float32Array(long),
    ink: new Float32Array(long),
  };
  const random = seeded(seed);
  for (let index = 0; index < count; index += 1) {
    writeGrain(shape, index, next(random), random());
  }
  return shape;
}
