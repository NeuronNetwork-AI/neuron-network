import { lerp } from "../math/scalar.ts";
import { add, lerp3, scale } from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import { spread } from "../random.ts";
import type { Random } from "../random.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../shape.ts";
import type { Grain, MakeShape } from "../shape.ts";

const SIDES = [3, 5, 7, 5, 3] as const;
const GAP = 0.21;
const NODE = 0.013;
const NODE_SHARE = 0.16;
const STRAND = 0.0022;
const WIDE = 1.2;

type Link = { readonly from: Vec3; readonly to: Vec3 };

const xOf = (layer: number) => WIDE * ((2 * layer) / (SIDES.length - 1) - 1);
const orderOf = (x: number) => (x / WIDE + 1) / 2;
const placeOf = (step: number, side: number) => (step - (side - 1) / 2) * GAP;

function layerOf(side: number, layer: number): Vec3[] {
  return Array.from({ length: side * side }, (_, index) => [
    xOf(layer),
    placeOf(Math.floor(index / side), side),
    placeOf(index % side, side),
  ]);
}

function nearestSteps(step: number, side: number, next: number): readonly number[] {
  const across = (step / (side - 1)) * (next - 1);
  return [...new Set([Math.floor(across), Math.ceil(across)])];
}

function linksFrom(layer: number): Link[] {
  const side = SIDES[layer] ?? 0;
  const next = SIDES[layer + 1];
  if (next === undefined) return [];
  return layerOf(side, layer).flatMap((from, index) =>
    nearestSteps(Math.floor(index / side), side, next).flatMap((row) =>
      nearestSteps(index % side, side, next).map((column) => ({
        from,
        to: [xOf(layer + 1), placeOf(row, next), placeOf(column, next)] as const,
      })),
    ),
  );
}

const NODES = SIDES.flatMap(layerOf);
const LINKS = SIDES.flatMap((_, layer) => linksFrom(layer));

function pick<Item>(items: readonly Item[], random: Random): Item {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) throw new Error("nothing to pick from");
  return item;
}

function nodeGrain(random: Random): Grain {
  const node = pick(NODES, random);
  const up = 1 - 2 * random();
  const angle = 2 * Math.PI * random();
  const wide = Math.sqrt(1 - up * up);
  const face: Vec3 = [wide * Math.cos(angle), up, wide * Math.sin(angle)];
  return {
    at: add(node, scale(face, NODE * Math.cbrt(random()))),
    face,
    signal: node[0],
    order: orderOf(node[0]),
    color: lerp3(PINK, BONE, 0.3 + 0.5 * random()),
    light: 0.55 + 0.4 * random(),
  };
}

function strandGrain(random: Random): Grain {
  const { from, to } = pick(LINKS, random);
  const along = random();
  const eased = along * along * (3 - 2 * along);
  const x = lerp(from[0], to[0], along);
  return {
    at: [
      x,
      lerp(from[1], to[1], eased) + STRAND * spread(random),
      lerp(from[2], to[2], eased) + STRAND * spread(random),
    ],
    signal: x,
    order: orderOf(x),
    color: lerp3(PINK, VIOLET, 0.1 + 0.75 * Math.sin(Math.PI * along)),
    light: 0.4 + 0.5 * random(),
  };
}

export const layers: MakeShape = (count) =>
  shapeOf(count, 19, (random) => (random() < NODE_SHARE ? nodeGrain(random) : strandGrain(random)));
