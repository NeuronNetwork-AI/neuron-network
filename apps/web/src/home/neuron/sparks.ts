import { POINT_BYTES } from "../gl/attributes.ts";
import { clamp } from "../math/scalar.ts";
import type { Vec3 } from "../math/vec3.ts";
import { PART_OFFSET } from "../points/record.ts";

export const SPARKS = 170;
const SPARK_PART = 8;
const STAGGER_MS = 2.1;
const FLIGHT_MS = 900;

export type Flight = {
  readonly from: Vec3;
  readonly to: Vec3;
  readonly leftAt: number;
};

function controlOf({ from, to }: Flight): Vec3 {
  return [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 0.45, (from[2] + to[2]) / 2 + 0.35];
}

function positionAt(flight: Flight, i: number, t: number): Vec3 {
  const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const spread = 0.012 * (1 - Math.abs(2 * e - 1)) * (i / SPARKS);
  const control = controlOf(flight);
  const along = (c: 0 | 1 | 2) =>
    (1 - e) * (1 - e) * flight.from[c] +
    2 * (1 - e) * e * control[c] +
    e * e * flight.to[c] +
    Math.sin(i * 12.7 + c * 4.1) * spread;
  return [along(0), along(1), along(2)];
}

function writeSpark(view: DataView, at: number, position: Vec3, tail: number): void {
  position.forEach((value, c) => {
    view.setInt16(at + c * 2, Math.round(clamp(value / 3, -1, 1) * 32767), true);
  });
  view.setInt8(at + 6, 0);
  view.setInt8(at + 7, 0);
  view.setInt8(at + 8, 127);
  view.setUint8(at + 9, 0);
  view.setUint8(at + 10, Math.round(tail * 255));
  view.setUint8(at + PART_OFFSET, SPARK_PART);
}

export function fillSparks(view: DataView, flight: Flight, now: number): number {
  let count = 0;
  for (let i = 0; i < SPARKS; i++) {
    const t = (now - flight.leftAt - i * STAGGER_MS) / FLIGHT_MS;
    if (t <= 0 || t >= 1) continue;
    writeSpark(view, count * POINT_BYTES, positionAt(flight, i, t), i / (SPARKS - 1));
    count++;
  }
  return count;
}
