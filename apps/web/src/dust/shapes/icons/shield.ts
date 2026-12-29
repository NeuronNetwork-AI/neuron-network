import type { Vec3 } from "../../math/vec3.ts";
import { keyhole } from "./keyhole.ts";
import type { Outline } from "./outline.ts";
import { closed } from "./outline.ts";
import { FAINT, icon, LINE, posed, SOFT, thick, THIN, tube } from "./parts.ts";

const STEPS = 28;
const DEPTH = 0.08;
const RIBS = 11;

const widthAt = (down: number) => 0.74 * (1 - Math.max(0, (down - 0.3) / 0.7) ** 2.1);
const heightAt = (down: number) => 0.82 - 1.72 * down;

function edge(side: number): Outline {
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const down = step / STEPS;
    return [side * widthAt(down), heightAt(down)] as const;
  });
}

const OUTLINE = closed([[0, 0.94], ...edge(1), ...edge(-1).toReversed()]);

const shrunk = (by: number): Outline => OUTLINE.map(([x, y]) => [x * by, y * by] as const);

function rib(index: number) {
  const down = (index + 0.5) / RIBS;
  const wide = widthAt(down) * 0.86;
  const points = Array.from({ length: STEPS + 1 }, (_, step): Vec3 => {
    const across = (2 * step) / STEPS - 1;
    return [wide * across, heightAt(down) * 0.86, DEPTH + 0.16 * (1 - across * across)];
  });
  return tube(points, THIN, FAINT);
}

export const shield = icon(103, [
  ...thick(OUTLINE, DEPTH, LINE),
  ...thick(shrunk(0.86), DEPTH, SOFT),
  ...Array.from({ length: RIBS }, (_, index) => rib(index)),
  ...posed(keyhole([0, 0.14], 0.03), { shift: [0, 0, DEPTH + 0.18] }),
]);
