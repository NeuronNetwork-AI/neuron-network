import { PINK, VIOLET } from "../../shape.ts";
import type { Vec3 } from "../../math/vec3.ts";
import { lerp3 } from "../../math/vec3.ts";
import { box, BRIGHT, icon, posed } from "./parts.ts";
import type { Part } from "./parts.ts";

const SIDE = 10;
const PITCH = 0.12;
const LAST = SIDE - 1;
const HALF: Vec3 = [0.036, 0.036, 0.036];
const LIT_WEIGHT = 5;
const CORNER_ON: Vec3 = [0.62, 0.42, 0];

const placeOf = (step: number) => (step - LAST / 2) * PITCH;

function cube(index: number): Part {
  const column = index % SIDE;
  const row = Math.floor(index / SIDE) % SIDE;
  const layer = Math.floor(index / SIDE ** 2);
  const center = [placeOf(column), placeOf(row), placeOf(layer)] as const;
  if (index === SIDE ** 3 - 1) {
    const lit = box(center, HALF, BRIGHT);
    return { ...lit, weight: LIT_WEIGHT * lit.weight };
  }
  const isOutside = column === 0 || row === LAST || layer === LAST;
  const color = lerp3(VIOLET, PINK, row / LAST);
  const part = box(center, HALF, { color, light: isOutside ? 1.1 : 0.12 });
  return { ...part, weight: part.weight * (isOutside ? 1 : 0.15) };
}

const CUBES = Array.from({ length: SIDE ** 3 }, (_, index) => cube(index));

export const thousandCubes = icon(73, posed(CUBES, { turn: CORNER_ON }));
