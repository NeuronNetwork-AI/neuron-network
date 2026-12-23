import { mul3, rotX, rotY, rotZ } from "../math/mat3.ts";
import type { Mat3 } from "../math/mat3.ts";
import type { Vec3 } from "../math/vec3.ts";

export type Neighbour = {
  readonly rot: Mat3;
  readonly off: Vec3;
  readonly s: number;
  readonly dim: number;
  readonly phase: number;
};

export const NEIGHBOURS: readonly Neighbour[] = [
  { rot: mul3(rotY(2.1), rotZ(0.5)), off: [-2.3, 0.8, -1.8], s: 0.72, dim: 0.09, phase: 1.3 },
  { rot: mul3(rotY(-1.2), rotX(0.7)), off: [2.5, -1.7, -2.4], s: 0.66, dim: 0.07, phase: 3.1 },
  { rot: mul3(rotY(3.4), rotZ(-0.8)), off: [1.9, 1.6, -1.4], s: 0.5, dim: 0.07, phase: 4.6 },
  { rot: mul3(rotX(-1.1), rotZ(2.2)), off: [-2.0, -1.7, -1.0], s: 0.48, dim: 0.08, phase: 2.2 },
];
