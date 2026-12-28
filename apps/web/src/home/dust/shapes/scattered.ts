import { lerp3 } from "../../math/vec3.ts";
import { spread } from "../random.ts";
import { PINK, shapeOf, VIOLET } from "../shape.ts";
import type { MakeShape } from "../shape.ts";

export const scattered: MakeShape = (count) =>
  shapeOf(count, 3, (random) => ({
    at: [spread(random) * 2.8, spread(random) * 1.8, spread(random) * 0.8],
    color: lerp3(VIOLET, PINK, random()),
    light: 0.5 * random(),
  }));
