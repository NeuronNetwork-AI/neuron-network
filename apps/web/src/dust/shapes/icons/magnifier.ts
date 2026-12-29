import type { Vec3 } from "../../math/vec3.ts";
import { atDepth, circle } from "./outline.ts";
import type { Spot } from "./outline.ts";
import { box, BRIGHT, icon, LINE, posed, SOFT, tube } from "./parts.ts";

const LENS: Spot = [-0.2, 0.22];
const RADIUS = 0.62;
const IN_THE_LENS: Vec3 = [LENS[0], LENS[1], 0];
const TOWARDS_THE_HANDLE = Math.SQRT1_2 * RADIUS;

const handle: readonly Vec3[] = [
  [LENS[0] + TOWARDS_THE_HANDLE + 0.04, LENS[1] - TOWARDS_THE_HANDLE - 0.04, 0],
  [0.86, -0.84, 0],
];

const TICK: readonly Vec3[] = [
  [-0.17, 0, 0.3],
  [-0.04, -0.13, 0.3],
  [0.2, 0.14, 0.3],
];

export const magnifier = icon(89, [
  tube(atDepth(circle(LENS, RADIUS), 0), 0.045, LINE),
  tube(atDepth(circle(LENS, RADIUS - 0.1), 0), 0.008, SOFT),
  tube(handle, 0.085, SOFT),
  ...posed([box([0, 0, 0], [0.24, 0.24, 0.24], SOFT)], {
    turn: [0.6, 0.45, 0],
    shift: IN_THE_LENS,
  }),
  ...posed([tube(TICK, 0.022, BRIGHT)], { shift: IN_THE_LENS }),
]);
