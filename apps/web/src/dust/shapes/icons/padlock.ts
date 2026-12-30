import { arc, atDepth, roundedBox } from "./outline.ts";
import type { Spot } from "./outline.ts";
import { FAINT, icon, pane, SOFT, thick, tube } from "./parts.ts";
import { keyhole } from "./keyhole.ts";

const BODY: Spot = [0.62, 0.48];
const BODY_AT: Spot = [0, -0.36];
const DEPTH = 0.2;
const SHACKLE = 0.38;

const shackle = atDepth(
  [
    [SHACKLE, 0.1],
    ...arc({ center: [0, 0.4], radius: SHACKLE, from: 0, to: Math.PI }),
    [-SHACKLE, 0.1],
  ],
  0,
);

export const padlock = icon(83, [
  ...thick(roundedBox(BODY_AT, BODY, 0.12), DEPTH),
  ...thick(roundedBox(BODY_AT, [0.52, 0.38], 0.08), DEPTH, SOFT),
  pane(BODY_AT, [0.6, 0.46], DEPTH, FAINT),
  tube(shackle, 0.075, SOFT),
  ...keyhole([0, -0.27], DEPTH + 0.01),
]);
