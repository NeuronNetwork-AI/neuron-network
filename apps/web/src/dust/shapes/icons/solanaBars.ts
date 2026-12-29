import { closed } from "./outline.ts";
import type { Outline } from "./outline.ts";
import { icon, pane, SOFT, thick } from "./parts.ts";

const HALF_WIDE = 0.72;
const HALF_TALL = 0.17;
const DEPTH = 0.1;

function bar(y: number, lean: number): Outline {
  const slant = 0.17 * lean;
  return closed([
    [-HALF_WIDE - slant, y - HALF_TALL],
    [HALF_WIDE - slant, y - HALF_TALL],
    [HALF_WIDE + slant, y + HALF_TALL],
    [-HALF_WIDE + slant, y + HALF_TALL],
  ]);
}

const BARS = [
  { y: 0.52, lean: 1 },
  { y: 0, lean: -1 },
  { y: -0.52, lean: 1 },
];

export const solanaBars = icon(
  61,
  BARS.flatMap(({ y, lean }) => [
    ...thick(bar(y, lean), DEPTH),
    pane([0, y], [HALF_WIDE - 0.17, HALF_TALL], DEPTH, SOFT),
  ]),
);
