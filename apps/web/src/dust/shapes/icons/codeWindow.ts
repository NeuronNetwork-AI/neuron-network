import type { Vec3 } from "../../math/vec3.ts";
import { circle, roundedBox } from "./outline.ts";
import type { Spot } from "./outline.ts";
import { BRIGHT, FAINT, flatLine, icon, LINE, pane, SOFT, thick, tube } from "./parts.ts";

const HALF: Spot = [0.94, 0.7];
const DEPTH = 0.07;
const NEAR = 0.2;
const BAR_AT = 0.46;
const STROKE = 0.045;

const opens: readonly Vec3[] = [
  [-0.28, 0.2, NEAR],
  [-0.56, -0.1, NEAR],
  [-0.28, -0.4, NEAR],
];
const closes: readonly Vec3[] = opens.map(([x, y, z]) => [-x, y, z]);
const slash: readonly Vec3[] = [
  [0.1, 0.26, NEAR],
  [-0.1, -0.46, NEAR],
];

const bar = [
  [-HALF[0], BAR_AT],
  [HALF[0], BAR_AT],
] as const;

export const codeWindow = icon(113, [
  ...thick(roundedBox([0, 0], HALF, 0.09), DEPTH),
  pane([0, 0], HALF, -DEPTH, FAINT),
  flatLine(bar, SOFT, DEPTH),
  ...[-0.82, -0.72, -0.62].map((x) => flatLine(circle([x, 0.58], 0.03), LINE, DEPTH)),
  tube(opens, STROKE, LINE),
  tube(closes, STROKE, LINE),
  tube(slash, STROKE, BRIGHT),
]);
