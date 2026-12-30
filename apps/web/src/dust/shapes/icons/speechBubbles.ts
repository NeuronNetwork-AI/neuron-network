import { arc, closed } from "./outline.ts";
import type { Outline, Spot } from "./outline.ts";
import { BRIGHT, flatLine, icon, LINE, pane, FAINT, posed, SOFT, thick } from "./parts.ts";
import type { Part } from "./parts.ts";

const DEPTH = 0.06;
const ROUND = 0.16;
const QUARTER = Math.PI / 2;

function bubble([wide, tall]: Spot, tailSide: number): Outline {
  const corner = (x: number, y: number, turn: number) =>
    arc({
      center: [x * (wide - ROUND), y * (tall - ROUND)],
      radius: ROUND,
      from: turn * QUARTER,
      to: (turn + 1) * QUARTER,
      steps: 10,
    });
  const tail: Outline = [
    [tailSide * wide * 0.25 - 0.1, -tall],
    [tailSide * wide * 0.62, -tall - 0.26],
    [tailSide * wide * 0.25 + 0.14, -tall],
  ];
  return closed([
    ...corner(1, 1, 0),
    ...corner(-1, 1, 1),
    ...corner(-1, -1, 2),
    ...tail,
    ...corner(1, -1, 3),
  ]);
}

const written = (y: number, from: number, to: number, isBright: boolean): Part =>
  flatLine(
    [
      [from, y],
      [to, y],
    ],
    isBright ? BRIGHT : SOFT,
    DEPTH,
  );

const ASKED: Spot = [0.56, 0.33];
const ANSWERED: Spot = [0.5, 0.27];

const question = [
  ...thick(bubble(ASKED, -1), DEPTH),
  pane([0, 0], ASKED, DEPTH, FAINT),
  written(0.12, -0.38, 0.36, true),
  written(0, -0.38, 0.22, true),
  written(-0.12, -0.38, 0.05, true),
];
const answer = [
  ...thick(bubble(ANSWERED, 1), DEPTH, LINE),
  pane([0, 0], ANSWERED, DEPTH, FAINT),
  written(0.08, -0.32, 0.32, false),
  written(-0.06, -0.32, 0.12, false),
];

export const speechBubbles = icon(79, [
  ...posed(question, { shift: [-0.38, 0.42, 0.16] }),
  ...posed(answer, { shift: [0.42, -0.36, -0.16] }),
]);
