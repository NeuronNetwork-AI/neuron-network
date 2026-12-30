import { closed } from "./outline.ts";
import { box, BRIGHT, FAINT, flatLine, icon, LINE, posed, SOFT, thick } from "./parts.ts";
import type { Part } from "./parts.ts";

const HALF_WIDE = 0.27;
const HALF_TALL = 0.86;
const DEPTH = 0.26;
const SERVERS = 11;

const cabinet = closed([
  [-HALF_WIDE, -HALF_TALL],
  [HALF_WIDE, -HALF_TALL],
  [HALF_WIDE, HALF_TALL],
  [-HALF_WIDE, HALF_TALL],
]);

function server(index: number, lit: number): readonly Part[] {
  const y = ((index + 0.5) / SERVERS) * 2 * (HALF_TALL - 0.05) - HALF_TALL + 0.05;
  const lamps = [0.07, 0.13, 0.19].map((x, lamp) =>
    box([x, y, DEPTH + 0.005], [0.012, 0.012, 0.004], (index + lamp) % 3 === lit ? BRIGHT : SOFT),
  );
  const grille = flatLine(
    [
      [-0.21, y],
      [0, y],
    ],
    SOFT,
    DEPTH,
  );
  return [
    box([0, y, DEPTH - 0.05], [HALF_WIDE - 0.03, 0.055, 0.045], FAINT),
    grille,
    ...lamps.map((part) => ({ ...part, weight: 6 * part.weight })),
  ];
}

const rack = (lit: number) => [
  ...thick(cabinet, DEPTH, LINE),
  ...Array.from({ length: SERVERS }, (_, index) => server(index, lit)).flat(),
];

export const serverRacks = icon(107, [
  ...posed(rack(0), { shift: [-0.64, 0, -0.14] }),
  ...posed(rack(1), { shift: [0, 0, 0.1] }),
  ...posed(rack(2), { shift: [0.64, 0, -0.14] }),
]);
