import { lerp3 } from "../math/vec3.ts";
import { spread } from "../random.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../shape.ts";
import type { MakeShape } from "../shape.ts";

const STRANDS = 44;
const TALL = 0.13;
const LOOSE = 0.0012;

export const current: MakeShape = (count) =>
  shapeOf(count, 37, (random) => {
    const lane = Math.floor(random() * STRANDS) / (STRANDS - 1);
    const across = 2 * random() - 1;
    const taper = (1 - across * across) ** 0.7;
    const bend = 4.2 * across + 2.6 * lane;
    const swell = Math.sin(bend) + 0.45 * Math.sin(1.9 * bend + 1.3);
    return {
      at: [
        across,
        TALL * taper * (0.55 * swell + 0.9 * (lane - 0.5)) + LOOSE * spread(random),
        TALL * taper * Math.cos(bend + 1.5 * lane),
      ],
      face: [0, Math.cos(bend), Math.sin(bend)],
      signal: across - 0.35 * lane,
      order: (across + 1) / 2,
      color: lerp3(lerp3(VIOLET, PINK, lane), BONE, 0.2 * random()),
      light: taper * (0.35 + 0.5 * random()),
    };
  });
