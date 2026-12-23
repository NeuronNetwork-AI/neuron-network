import { POINT_BYTES } from "../gl/attributes.ts";
import { PART_OFFSET } from "./record.ts";

export const DUST_POINTS = 1600;
const DUST_PART = 7;

export function makeDust(random: () => number): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(DUST_POINTS * POINT_BYTES));
  for (let i = 0; i < DUST_POINTS; i++) {
    const at = i * POINT_BYTES;
    const u = random() * 2 - 1;
    const theta = random() * Math.PI * 2;
    const r = 0.5 + random() * 0.7;
    const s = Math.sqrt(1 - u * u);
    view.setInt16(at, Math.round(s * Math.cos(theta) * r * 0.85 * 32767), true);
    view.setInt16(at + 2, Math.round(u * r * 0.7 * 32767), true);
    view.setInt16(at + 4, Math.round(s * Math.sin(theta) * r * 0.85 * 32767), true);
    view.setUint8(at + 10, Math.floor(random() * 256));
    view.setUint8(at + PART_OFFSET, DUST_PART);
  }
  return new Uint8Array(view.buffer);
}
