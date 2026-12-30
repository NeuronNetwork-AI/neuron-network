import { arc, circle, roundedBox } from "./outline.ts";
import type { Outline, Spot } from "./outline.ts";
import { box, BRIGHT, FAINT, flatLine, icon, LINE, pane, SOFT, thick } from "./parts.ts";
import type { Part } from "./parts.ts";

const HALF: Spot = [0.94, 0.44];
const DEPTH = 0.13;
const FAN_AT = [-0.46, 0.42];
const FAN = 0.36;
const BLADES = 9;
const TEETH = 14;

function blade(x: number, turn: number): Outline {
  const [from, long] = [0.1, 0.24];
  return Array.from({ length: 13 }, (_, step) => {
    const share = step / 12;
    const out = from + long * share;
    const angle = turn + 0.9 * share;
    return [x + out * Math.cos(angle), out * Math.sin(angle)] as const;
  });
}

function fan(x: number): readonly Part[] {
  const blades = Array.from({ length: BLADES }, (_, index) =>
    flatLine(blade(x, (2 * Math.PI * index) / BLADES), LINE, DEPTH),
  );
  return [
    ...thick(circle([x, 0], FAN), DEPTH),
    flatLine(circle([x, 0], 0.09), BRIGHT, DEPTH),
    flatLine(arc({ center: [x, 0], radius: 0.05, from: 0, to: 6.28 }), BRIGHT, DEPTH),
    ...blades,
  ];
}

const teeth = Array.from({ length: TEETH }, (_, index) =>
  box([-0.5 + index * 0.055, -0.5, 0], [0.017, 0.055, 0.02], BRIGHT),
);

export const graphicsCard = icon(97, [
  ...thick(roundedBox([0, 0], HALF, 0.07), DEPTH),
  pane([0, 0], HALF, -DEPTH, FAINT),
  ...FAN_AT.flatMap(fan),
  box([-0.99, -0.06, 0], [0.018, 0.56, 0.16], SOFT),
  ...teeth,
]);
