import { lerp3 } from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import { spread } from "../random.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../shape.ts";
import type { MakeShape } from "../shape.ts";

const STRANDS = 54;
const LOOSE = 0.0025;

function swellAt(around: number, up: number): number {
  return (
    0.1 * Math.sin(3 * around + 4 * up) +
    0.06 * Math.sin(2 * around - 5 * up + 1.1) +
    0.03 * Math.sin(5 * around + 2 * up + 2.3)
  );
}

export const ball: MakeShape = (count) =>
  shapeOf(count, 31, (random) => {
    const lane = (Math.floor(random() * STRANDS) + 0.5) / STRANDS;
    const up = 1 - 2 * lane;
    const share = random();
    const around = 2 * Math.PI * share;
    const wide = Math.sqrt(1 - up * up);
    const face: Vec3 = [wide * Math.cos(around), up, wide * Math.sin(around)];
    const radius = 0.86 * (1 + wide * swellAt(around, up)) + LOOSE * spread(random);
    return {
      at: [face[0] * radius, face[1] * radius, face[2] * radius],
      face,
      signal: 2 * share - 1,
      order: lane,
      color: lerp3(lerp3(VIOLET, PINK, lane), BONE, 0.2 * random()),
      light: (0.25 + 0.75 * wide) * (0.35 + 0.5 * random()),
    };
  });
