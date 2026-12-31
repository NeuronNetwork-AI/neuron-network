import type { Vec3 } from "../../math/vec3.ts";

export type Spot = readonly [number, number];

export type Outline = readonly Spot[];

const CORNER_STEPS = 10;

type Arc = {
  readonly center: Spot;
  readonly radius: number;
  readonly from: number;
  readonly to: number;
  readonly steps?: number;
};

export function arc({ center: [x, y], radius, from, to, steps = 64 }: Arc): Outline {
  return Array.from({ length: steps + 1 }, (_, step) => {
    const angle = from + ((to - from) * step) / steps;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)] as const;
  });
}

export const circle = (center: Spot, radius: number): Outline =>
  arc({ center, radius, from: 0, to: 2 * Math.PI });

export function roundedBox([x, y]: Spot, [wide, tall]: Spot, radius: number): Outline {
  const [across, up] = [wide - radius, tall - radius];
  const corners: readonly Spot[] = [
    [x + across, y + up],
    [x - across, y + up],
    [x - across, y - up],
    [x + across, y - up],
  ];
  const rounded = corners.flatMap((center, corner) => {
    const from = (corner * Math.PI) / 2;
    return arc({ center, radius, from, to: from + Math.PI / 2, steps: CORNER_STEPS });
  });
  return closed(rounded);
}

export function closed(outline: Outline): Outline {
  return [...outline, ...outline.slice(0, 1)];
}

export const atDepth = (outline: Outline, z: number): readonly Vec3[] =>
  outline.map(([x, y]) => [x, y, z]);
