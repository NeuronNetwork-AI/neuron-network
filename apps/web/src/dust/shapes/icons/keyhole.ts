import { arc, closed } from "./outline.ts";
import type { Spot } from "./outline.ts";
import { BRIGHT, thick } from "./parts.ts";

const HEAD = 0.1;

export function keyhole([x, y]: Spot, depth: number) {
  const head = arc({
    center: [x, y],
    radius: HEAD,
    from: -0.3 * Math.PI,
    to: 1.3 * Math.PI,
    steps: 40,
  });
  return thick(closed([...head, [x - 0.09, y - 0.3], [x + 0.09, y - 0.3]]), depth, BRIGHT);
}
