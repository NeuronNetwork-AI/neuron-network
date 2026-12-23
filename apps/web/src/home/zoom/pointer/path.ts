import type { Point } from "./anchor.ts";

type Route = {
  readonly start: Point;
  readonly marker: Point;
  readonly columnRight: number;
};

const spot = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

export function arcTo({ start, marker, columnRight }: Route): string {
  const [sx, sy] = start;
  const [mx, my] = marker;
  const dx = mx - sx;
  const dy = my - sy;
  const c1x = Math.max(columnRight + 48, sx + 0.45 * dx);
  const c2x = sx + 0.8 * dx;
  const c2y = sy + 0.3 * dy - 0.14 * Math.abs(dx);
  const vx = mx - c2x;
  const vy = my - c2y;
  const length = Math.hypot(vx, vy) || 1;
  const ex = mx - (vx / length) * 13;
  const ey = my - (vy / length) * 13;
  return `M${spot(sx, sy)} C${spot(c1x, sy)} ${spot(c2x, c2y)} ${spot(ex, ey)}`;
}
