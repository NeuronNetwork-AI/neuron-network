import type { Vec3 } from "../../math/vec3.ts";
import type { Random } from "../random.ts";

const EDGE_SHARE = 0.5;

function towardsEdge(half: number, random: Random): number {
  const across = 2 * random() - 1;
  return random() < EDGE_SHARE
    ? half * Math.sign(across) * (1 - 0.12 * across * across)
    : half * across;
}

export function onBox([x, y, z]: Vec3, random: Random): { at: Vec3; face: Vec3 } {
  const [sides, caps, fronts] = [y * z, x * z, x * y];
  const pick = random() * (sides + caps + fronts);
  const way = random() < 0.5 ? -1 : 1;
  const spot: Vec3 = [towardsEdge(x, random), towardsEdge(y, random), towardsEdge(z, random)];
  if (pick < sides) return { at: [way * x, spot[1], spot[2]], face: [way, 0, 0] };
  if (pick < sides + caps) return { at: [spot[0], way * y, spot[2]], face: [0, way, 0] };
  return { at: [spot[0], spot[1], way * z], face: [0, 0, way] };
}
