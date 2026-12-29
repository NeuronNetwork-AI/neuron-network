import type { Vec3 } from "../../math/vec3.ts";
import { BRIGHT, FAINT, icon, LINE, SOFT, THIN, tube } from "./parts.ts";
import type { Ink, Part } from "./parts.ts";

const HALF_TALL = 0.62;
const LEAVES = 9;
const STEPS = 24;
const WRITTEN_LINES = 8;

const riseAt = (across: number) => 0.34 * Math.sin(Math.PI * across ** 0.6) * (1 - 0.35 * across);

function leafEdge(side: number, y: number, leaf: number, [from, to]: readonly [number, number]) {
  return Array.from({ length: STEPS + 1 }, (_, step): Vec3 => {
    const across = from + ((to - from) * step) / STEPS;
    return [side * across * 0.96, y, riseAt(across) - 0.028 * leaf * across ** 0.3 - 0.1];
  });
}

const line = (points: readonly Vec3[], ink: Ink) => tube(points, THIN, ink);

function half(side: number): readonly Part[] {
  const leaves = Array.from({ length: LEAVES }, (_, leaf) => {
    const ink = leaf === 0 ? LINE : FAINT;
    const [top, foot] = [HALF_TALL, -HALF_TALL].map((y) => leafEdge(side, y, leaf, [0, 1]));
    if (!top || !foot) return [];
    const fore = [...top.slice(-1), ...foot.slice(-1)];
    return [line(top, ink), line(foot, ink), line(fore, ink)];
  });
  const writing = Array.from({ length: WRITTEN_LINES }, (_, row) => {
    const isLast = side > 0 && row === WRITTEN_LINES - 1;
    const y = 0.44 - row * 0.125;
    return line(leafEdge(side, y, -0.2, [0.16, isLast ? 0.5 : 0.86]), isLast ? BRIGHT : SOFT);
  });
  return [...leaves.flat(), ...writing];
}

const SPINE: readonly Vec3[] = [
  [0, HALF_TALL, -0.1],
  [0, -HALF_TALL, -0.1],
];

export const openBook = icon(71, [...half(-1), ...half(1), tube(SPINE, 0.015, LINE)]);
