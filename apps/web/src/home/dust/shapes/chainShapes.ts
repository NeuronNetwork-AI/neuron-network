import { add, lerp3 } from "../../math/vec3.ts";
import type { Vec3 } from "../../math/vec3.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../shape.ts";
import type { MakeShape } from "../shape.ts";
import { onBox } from "./boxes.ts";

const BLOCKS_WIDE = 14;
const STORY_BLOCKS = 140;
const BLOCK: Vec3 = [0.058, 0.05, 0.022];
const BLOCK_PITCH = { x: 0.19, y: 0.17 };

const SLABS_WIDE = 5;
const SLABS = 45;
const OURS: ReadonlySet<number> = new Set([22, 23]);
const SLAB: Vec3 = [0.13, 0.034, 0.1];
const SLAB_PITCH = { x: 0.3, y: 0.125 };
const CASE: Vec3 = [0.84, 0.64, 0.24];

type Pitch = { readonly x: number; readonly y: number };

function spotIn(index: number, wide: number, tall: number, pitch: Pitch): Vec3 {
  const column = index % wide;
  const row = Math.floor(index / wide);
  return [(column - (wide - 1) / 2) * pitch.x, ((tall - 1) / 2 - row) * pitch.y, 0];
}

export const storyChain: MakeShape = (count) =>
  shapeOf(count, 31, (random) => {
    const block = Math.floor(random() * STORY_BLOCKS);
    const { at, face } = onBox(BLOCK, random);
    const spot = spotIn(block, BLOCKS_WIDE, STORY_BLOCKS / BLOCKS_WIDE, BLOCK_PITCH);
    const along = block / STORY_BLOCKS;
    return {
      at: add(at, spot),
      face,
      signal: 2 * along - 1,
      order: along,
      color: lerp3(VIOLET, PINK, 0.35 + 0.6 * random()),
      light: 0.5 + 0.9 * random(),
    };
  });

export const oneBlock: MakeShape = (count) =>
  shapeOf(count, 37, (random) => {
    if (random() < 0.22) {
      const { at, face } = onBox(CASE, random);
      return { at, face, color: lerp3(VIOLET, PINK, 0.5), light: 0.35 + 0.5 * random() };
    }
    const isOurs = random() < 0.12;
    const slab = isOurs ? 22 + Math.floor(random() * 2) : Math.floor(random() * SLABS);
    const { at, face } = onBox(SLAB, random);
    const isLit = OURS.has(slab);
    return {
      at: add(at, spotIn(slab, SLABS_WIDE, SLABS / SLABS_WIDE, SLAB_PITCH)),
      face,
      color: isLit ? lerp3(PINK, BONE, 0.4) : VIOLET,
      light: isLit ? 0.8 + 0.8 * random() : 0.35 + 0.5 * random(),
    };
  });
