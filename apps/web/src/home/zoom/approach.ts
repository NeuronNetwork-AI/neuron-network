import { look, mul } from "../math/mat4.ts";
import { clamp, easeInOutCubic } from "../math/scalar.ts";
import { scale } from "../math/vec3.ts";
import { pchip } from "../math/pchip.ts";
import { fillDist, orbitDir, projection } from "./camera.ts";
import type { Framing } from "./camera.ts";
import { CELL_BODY } from "./layout.ts";
import type { SceneMoment } from "./scene.ts";

const CHAIN_DISTANCE = 15;
const AT_CELL_BODY = 0.4;

const easeOut = (x: number): number => 1 - Math.pow(1 - clamp(x), 3);

export function approachDistance(level: number, aspect: number, framing: Framing): number {
  const start = fillDist(framing, CELL_BODY * 1.04, CELL_BODY * 1.04, aspect);
  const body = Math.max(fillDist(framing, 25, 25, aspect), 30);
  const share = Math.log(start / body) / Math.log(start / CHAIN_DISTANCE);
  if (level <= AT_CELL_BODY) {
    return start * Math.pow(CHAIN_DISTANCE / start, share * easeOut(level / AT_CELL_BODY));
  }
  const spark = Math.min(body * 0.5, CHAIN_DISTANCE * 1.65);
  const distances = [body, body * 0.68, spark, CHAIN_DISTANCE].map((value) => Math.log(value));
  return Math.exp(pchip({ x: [AT_CELL_BODY, 0.5, 0.62, 1.0], y: distances }, level));
}

export function approachCamera(level: number, moment: SceneMoment) {
  const { now, aspect, framing, orbit } = moment;
  const spin = -2 * Math.PI * easeInOutCubic(clamp(level / 0.36));
  const dir = orbitDir(orbit, now / 1000, 0, spin);
  const dist = approachDistance(level, aspect, framing);
  const eye = scale(dir, dist);
  const lens = { aspect, near: Math.max(0.05, dist * 0.01), far: dist + CELL_BODY * 3 };
  const vp = mul(projection(framing, lens), look(eye, [0, 0, 0], [0, 1, 0]));
  return { vp, eye, dist };
}
