import { add, lerp3, scale } from "../../math/vec3.ts";
import type { Vec3 } from "../../math/vec3.ts";
import { seeded, spread } from "../random.ts";
import type { Random } from "../random.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../shape.ts";
import type { Grain, MakeShape } from "../shape.ts";

const SIZES = [6, 9, 11, 11, 9, 6] as const;
const NODE_SHARE = 0.34;
const NODE = 0.034;
const LINKS_EACH = 4;
const TALL = 0.165;

type Link = { readonly from: Vec3; readonly to: Vec3 };

function columnOf(size: number, column: number, random: Random): Vec3[] {
  const x = (2 * column) / (SIZES.length - 1) - 1;
  return Array.from({ length: size }, (_, row) => [
    x,
    (row - (size - 1) / 2) * TALL,
    0.22 * spread(random),
  ]);
}

function linksBetween(columns: readonly Vec3[][], random: Random): Link[] {
  return columns.flatMap((column, at) => {
    const next = columns[at + 1] ?? [];
    return column.flatMap((from) =>
      Array.from({ length: LINKS_EACH }, () => next[Math.floor(random() * next.length)])
        .filter((to) => to !== undefined)
        .map((to) => ({ from, to })),
    );
  });
}

const pick = <Item>(items: readonly Item[], random: Random): Item | undefined =>
  items[Math.floor(random() * items.length)];

function nodeGrain(node: Vec3, random: Random): Grain {
  const up = 1 - 2 * random();
  const angle = 2 * Math.PI * random();
  const wide = Math.sqrt(1 - up * up);
  const face: Vec3 = [wide * Math.cos(angle), up, wide * Math.sin(angle)];
  return {
    at: add(node, scale(face, NODE)),
    face,
    signal: node[0],
    order: (node[0] + 1) / 2,
    color: lerp3(PINK, BONE, 0.35 * random()),
    light: 0.6 + 0.7 * random(),
  };
}

function linkGrain({ from, to }: Link, random: Random): Grain {
  const at = add(lerp3(from, to, random()), scale([spread(random), spread(random), 0], 0.003));
  return {
    at,
    signal: at[0],
    order: (at[0] + 1) / 2,
    color: lerp3(VIOLET, PINK, 0.3 + 0.5 * random()),
    light: 0.35 + 0.5 * random(),
  };
}

export const layers: MakeShape = (count) => {
  const layout = seeded(17);
  const columns = SIZES.map((size, column) => columnOf(size, column, layout));
  const nodes = columns.flat();
  const links = linksBetween(columns, layout);
  return shapeOf(count, 19, (random) => {
    const node = random() < NODE_SHARE ? pick(nodes, random) : undefined;
    if (node) return nodeGrain(node, random);
    const link = pick(links, random);
    if (!link) throw new Error("the network has no links");
    return linkGrain(link, random);
  });
};
