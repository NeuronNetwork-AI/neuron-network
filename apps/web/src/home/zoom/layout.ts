import type { Vec3 } from "../math/vec3.ts";

export const PINK: Vec3 = [0.91, 0.55, 0.8];
export const VIOLET: Vec3 = [0.6, 0.27, 1.0];

export const CHAIN_BLOCKS = 140;
export const NX = 5;
export const NY = 6;
export const NZ = 5;
const PITCH = 1.0;
export const BLOCK_SIZE = 0.78;
export const TARGET = 3 + 4 * NX + 3 * NX * NZ;

export function cellPos(i: number): Vec3 {
  const x = i % NX;
  const z = Math.floor(i / NX) % NZ;
  const y = Math.floor(i / (NX * NZ));
  return [(x - (NX - 1) / 2) * PITCH, (y - (NY - 1) / 2) * PITCH, (z - (NZ - 1) / 2) * PITCH];
}

export const TEXTURE_W = 1218;
export const TEXTURE_H = 272;
export const SLAB_W = 0.15;
export const SLAB_H = SLAB_W * (TEXTURE_H / TEXTURE_W);
export const GX = 5;
export const GY = 9;
export const OURS = [22, 23] as const;

export function slabPos(i: number): Vec3 {
  const x = i % GX;
  const y = Math.floor(i / GX);
  return [(x - (GX - 1) / 2) * 0.185, ((GY - 1) / 2 - y) * 0.095, 0];
}

export const PLATE_W = 1;
export const PLATE_H = PLATE_W * (TEXTURE_H / TEXTURE_W);
export const SLAB_DEPTH = 0.08;
export const PATCH = { x0: 142, y0: 0, w: 12, h: 8 } as const;

export const CELL_BODY = 165;
