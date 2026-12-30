import { add, lerp3, norm, scale } from "../../math/vec3.ts";
import type { Vec3 } from "../../math/vec3.ts";

export type Track = {
  readonly long: number;
  readonly at: (share: number) => { readonly spot: Vec3; readonly along: Vec3 };
};

const between = (from: Vec3, to: Vec3): Vec3 => add(to, scale(from, -1));

export function track(points: readonly Vec3[]): Track {
  const legs = points.slice(1).map((to, index) => {
    const from = points[index] ?? to;
    return { from, to, long: Math.hypot(...between(from, to)) };
  });
  const long = legs.reduce((total, leg) => total + leg.long, 0);
  const at = (share: number) => {
    let left = share * long;
    const leg = legs.find((each) => (left -= each.long) <= 0) ?? legs.at(-1);
    if (!leg) throw new Error("a line needs two points");
    const spot = lerp3(leg.from, leg.to, leg.long > 0 ? 1 + left / leg.long : 0);
    return { spot, along: norm(between(leg.from, leg.to)) };
  };
  return { long, at };
}
