import { scale } from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import { partOf, positionOf } from "../points/record.ts";
import { CELL_BODY } from "./layout.ts";

const NUCLEUS = 4;
const BANDS_DOWN = 12;
const BANDS_ROUND = 24;

export type PointList = { readonly view: DataView; readonly count: number };

function nucleusPoints({ view, count }: PointList): Vec3[] {
  return Array.from({ length: count }, (_, i) => i)
    .filter((i) => partOf(view, i) === NUCLEUS)
    .map((i) => positionOf(view, i));
}

export function centreOf(cell: PointList): Vec3 {
  const points = nucleusPoints(cell);
  const [x, y, z] = points.reduce<Vec3>(
    (sum, at) => [sum[0] + at[0], sum[1] + at[1], sum[2] + at[2]],
    [0, 0, 0],
  );
  const share = (sum: number) => (points.length ? (sum / points.length / 32767) * CELL_BODY : 0);
  return [share(x), share(y), share(z)];
}

export function directionBucket([x, y, z]: Vec3): number {
  const r = Math.hypot(x, y, z) || 1;
  const down = Math.acos(Math.max(-1, Math.min(1, y / r)));
  const round = Math.atan2(z, x) + Math.PI;
  return (
    Math.min(BANDS_DOWN - 1, Math.floor((down / Math.PI) * BANDS_DOWN)) * BANDS_ROUND +
    Math.min(BANDS_ROUND - 1, Math.floor((round / (2 * Math.PI)) * BANDS_ROUND))
  );
}

function nearestFilled(buckets: readonly number[][], key: number): number[] {
  const row = Math.floor(key / BANDS_ROUND) * BANDS_ROUND;
  let list = buckets[key] ?? [];
  for (let ring = 1; !list.length && ring < BANDS_ROUND; ring++) {
    list = buckets[row + (((key % BANDS_ROUND) + ring) % BANDS_ROUND)] ?? [];
  }
  return list;
}

function sparkSources(cell: PointList, centre: Vec3) {
  const sources = nucleusPoints(cell).map((at): Vec3 => {
    const [x, y, z] = scale(at, CELL_BODY / 32767);
    return [(x - centre[0]) * 0.02, (y - centre[1]) * 0.02, (z - centre[2]) * 0.02];
  });
  const buckets = Array.from({ length: BANDS_DOWN * BANDS_ROUND }, (): number[] => []);
  sources.forEach((source, index) => buckets[directionBucket(source)]?.push(index));
  return { sources, buckets };
}

export function pairSources(cell: PointList, centre: Vec3, blocks: PointList) {
  const { sources, buckets } = sparkSources(cell, centre);
  if (!sources.length) return null;
  const paired = new Float32Array(blocks.count * 3);
  for (let i = 0; i < blocks.count; i++) {
    const list = nearestFilled(buckets, directionBucket(positionOf(blocks.view, i)));
    const pick = list.length ? (list[(i * 7919) % list.length] ?? 0) : i % sources.length;
    paired.set(sources[pick] ?? [0, 0, 0], i * 3);
  }
  return paired;
}
