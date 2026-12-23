import { POINT_BYTES } from "../gl/attributes.ts";
import type { Vec3 } from "../math/vec3.ts";

export const PART_OFFSET = 11;

export function partOf(view: DataView, index: number): number {
  return view.getUint8(index * POINT_BYTES + PART_OFFSET);
}

export function positionOf(view: DataView, index: number): Vec3 {
  const at = index * POINT_BYTES;
  return [view.getInt16(at, true), view.getInt16(at + 2, true), view.getInt16(at + 4, true)];
}
