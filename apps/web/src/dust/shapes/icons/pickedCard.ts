import type { Vec3 } from "../../math/vec3.ts";
import { arc, circle, roundedBox } from "./outline.ts";
import type { Outline, Spot } from "./outline.ts";
import { BRIGHT, FAINT, flatLine, icon, LINE, pane, posed, SOFT, thick } from "./parts.ts";
import type { Ink } from "./parts.ts";

const CARD: Spot = [0.36, 0.54];
const DEPTH = 0.02;

const sided = (sides: number, radius: number): Outline =>
  arc({
    center: [0, 0.08],
    radius,
    from: Math.PI / 2,
    to: 2.5 * Math.PI,
    steps: sides,
  });

const MIDDLE: Spot = [0, 0.08];
const PETALS = Array.from({ length: 6 }, (_, index) => {
  const angle = (index * Math.PI) / 3;
  return circle([0.1 * Math.cos(angle), 0.08 + 0.1 * Math.sin(angle)], 0.1);
});

type Card = {
  readonly emblem: readonly Outline[];
  readonly ink: Ink;
  readonly turn: Vec3;
  readonly shift: Vec3;
};

const CARDS: readonly Card[] = [
  {
    emblem: [sided(3, 0.2), sided(3, 0.11)],
    ink: SOFT,
    turn: [0, 0, 0.32],
    shift: [-0.52, -0.2, -0.12],
  },
  {
    emblem: [sided(6, 0.2), sided(6, 0.12)],
    ink: SOFT,
    turn: [0, 0, -0.32],
    shift: [0.52, -0.2, -0.12],
  },
  {
    emblem: [circle(MIDDLE, 0.22), ...PETALS],
    ink: BRIGHT,
    turn: [0, 0, 0],
    shift: [0, 0.26, 0.2],
  },
];

const NAME_LINE: Outline = [
  [-0.18, -0.3],
  [0.18, -0.3],
];
const DETAIL_LINE: Outline = [
  [-0.11, -0.39],
  [0.11, -0.39],
];

function card({ emblem, ink, turn, shift }: Card) {
  const drawn = [...emblem, NAME_LINE, DETAIL_LINE].map((line) => flatLine(line, ink, DEPTH));
  const sheet = pane([0, 0], CARD, DEPTH, FAINT);
  const edge = thick(roundedBox([0, 0], CARD, 0.07), DEPTH, ink === BRIGHT ? BRIGHT : LINE);
  return posed([...edge, sheet, ...drawn], { turn, shift });
}

export const pickedCard = icon(109, CARDS.flatMap(card));
