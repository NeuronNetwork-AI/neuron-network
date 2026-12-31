import { add, lerp3, ringAround, scale, turned } from "../../math/vec3.ts";
import type { Vec3 } from "../../math/vec3.ts";
import type { Random } from "../../random.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../../shape.ts";
import type { MakeShape } from "../../shape.ts";
import { onBox } from "../boxes.ts";
import { atDepth } from "./outline.ts";
import type { Outline, Spot } from "./outline.ts";
import { track } from "./track.ts";

export type Ink = { readonly color: Vec3; readonly light: number };

type Speck = { readonly at: Vec3; readonly face: Vec3; readonly ink: Ink };

export type Part = { readonly weight: number; readonly speck: (random: Random) => Speck };

export const LINE: Ink = { color: lerp3(PINK, VIOLET, 0.15), light: 1 };
export const SOFT: Ink = { color: lerp3(PINK, VIOLET, 0.7), light: 0.7 };
export const FAINT: Ink = { color: VIOLET, light: 0.3 };
export const BRIGHT: Ink = { color: lerp3(BONE, PINK, 0.25), light: 1.35 };

export const THIN = 0.006;
const LEAST_WEIGHT = 0.014;
const SHEET_WEIGHT = 0.045;

export function tube(points: readonly Vec3[], radius: number, ink: Ink): Part {
  const { long, at } = track(points);
  return {
    weight: long * (LEAST_WEIGHT + radius),
    speck: (random) => {
      const { spot, along } = at(random());
      const face = ringAround(along, 2 * Math.PI * random());
      return { at: add(spot, scale(face, radius)), face, ink };
    },
  };
}

export const flatLine = (outline: Outline, ink: Ink, z = 0): Part =>
  tube(atDepth(outline, z), THIN, ink);

export function box(center: Vec3, half: Vec3, ink: Ink): Part {
  const [x, y, z] = half;
  return {
    weight: 8 * (x * y + y * z + x * z) * SHEET_WEIGHT,
    speck: (random) => {
      const { at, face } = onBox(half, random);
      return { at: add(at, center), face, ink };
    },
  };
}

export function pane([x, y]: Spot, [wide, tall]: Spot, z: number, ink: Ink): Part {
  return {
    weight: 4 * wide * tall * SHEET_WEIGHT,
    speck: (random) => ({
      at: [x + wide * (2 * random() - 1), y + tall * (2 * random() - 1), z],
      face: [0, 0, 1],
      ink,
    }),
  };
}

function wall(outline: Outline, depth: number, ink: Ink): Part {
  const { long, at } = track(atDepth(outline, 0));
  return {
    weight: 2 * long * depth * SHEET_WEIGHT,
    speck: (random) => {
      const { spot, along } = at(random());
      const face: Vec3 = [along[1], -along[0], 0];
      return { at: [spot[0], spot[1], depth * (2 * random() - 1)], face, ink };
    },
  };
}

export const thick = (outline: Outline, depth: number, ink: Ink = LINE): readonly Part[] => [
  flatLine(outline, ink, depth),
  flatLine(outline, SOFT, -depth),
  wall(outline, depth, FAINT),
];

type Pose = { readonly turn?: Vec3; readonly shift?: Vec3 };

const STILL: Vec3 = [0, 0, 0];

export const posed = (parts: readonly Part[], { turn = STILL, shift = STILL }: Pose) =>
  parts.map(({ weight, speck }): Part => ({
    weight,
    speck: (random) => {
      const { at, face, ink } = speck(random);
      return { at: add(turned(at, turn), shift), face: turned(face, turn), ink };
    },
  }));

export function icon(seed: number, parts: readonly Part[]): MakeShape {
  const total = parts.reduce((sum, { weight }) => sum + weight, 0);
  return (count) =>
    shapeOf(count, seed, (random) => {
      let left = random() * total;
      const part = parts.find(({ weight }) => (left -= weight) <= 0) ?? parts[0];
      if (!part) throw new Error("an icon needs a part");
      const { at, face, ink } = part.speck(random);
      return {
        at,
        face,
        signal: at[0],
        order: (at[0] + 1) / 2,
        color: ink.color,
        light: ink.light * (0.5 + 0.8 * random()),
      };
    });
}
