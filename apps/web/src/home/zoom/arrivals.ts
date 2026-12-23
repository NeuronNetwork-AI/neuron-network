import type { Vec3 } from "../math/vec3.ts";
import type { Points } from "../points/pointsDownload.ts";
import { centreOf } from "./nucleus.ts";

const ENOUGH_TO_CENTRE = 3000;

export function createArrivals() {
  let view = new DataView(new ArrayBuffer(0));
  let count = 0;
  let latest: Points | null = null;
  let centre: Vec3 | null = null;

  return {
    cloud: () => ({ view, count }),
    centre: (): Vec3 => centre ?? [0, 0, 0],
    hasEnded: () => latest?.ended ?? false,
    hasFailed: () => latest?.failed ?? false,
    take: (points: Points): void => {
      latest = points;
      if (points.got > count) {
        count = points.got;
        view = new DataView(points.bytes.buffer);
      }
      const isEnough = count >= ENOUGH_TO_CENTRE || (points.ended && count > 0);
      if (!centre && isEnough) centre = centreOf({ view, count });
    },
  };
}

export type Arrivals = ReturnType<typeof createArrivals>;
