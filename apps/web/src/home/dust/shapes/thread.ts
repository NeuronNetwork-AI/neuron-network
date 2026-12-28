import { lerp3 } from "../../math/vec3.ts";
import { spread } from "../random.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../shape.ts";
import type { MakeShape } from "../shape.ts";

const STRANDS = 5;
const TURNS = 3.2;
const WIDEST = 0.034;

export const thread: MakeShape = (count) =>
  shapeOf(count, 53, (random) => {
    const strand = Math.floor(random() * STRANDS);
    const across = 2 * random() - 1;
    const taper = 1 - across ** 4;
    const angle = 2 * Math.PI * (strand / STRANDS + (across * TURNS * (1 + strand * 0.13)) / 2);
    const out = WIDEST * taper * (0.55 + 0.45 * Math.sin(across * 5 + strand));
    const loose = 0.0016 * spread(random);
    return {
      at: [across, out * Math.cos(angle) + loose, out * Math.sin(angle) + loose],
      face: [0, Math.cos(angle), Math.sin(angle)],
      signal: across,
      order: (across + 1) / 2,
      color: lerp3(lerp3(VIOLET, PINK, 0.3 + 0.6 * random()), BONE, 0.2 * taper),
      light: taper * (0.5 + 0.6 * random()),
    };
  });
