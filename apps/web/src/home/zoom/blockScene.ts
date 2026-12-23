import { look, mul } from "../math/mat4.ts";
import { clamp, easeInOutCubic } from "../math/scalar.ts";
import { lerp3, scale } from "../math/vec3.ts";
import { fillDist, projection } from "./camera.ts";
import { GX, GY, OURS, PINK, SLAB_H, SLAB_W, slabPos, VIOLET } from "./layout.ts";
import type { BlockScene, Box, SceneMoment } from "./scene.ts";

function transaction(i: number, u: number, t: number): Box {
  const isOurs = OURS.some((ours) => ours === i);
  const g = isOurs
    ? (1.1 + 0.4 * Math.sin(t * 3 + i)) * (1 - 0.8 * easeInOutCubic(clamp((u - 0.25) / 0.6)))
    : 0.13;
  const col = scale(isOurs ? PINK : VIOLET, g);
  return { c: slabPos(i), s: 1, col, scale: [SLAB_W, SLAB_H, 0.012], a: 1 };
}

function blockCamera(u: number, { aspect, framing }: SceneMoment) {
  const start = fillDist(framing, 0.51, 0.51, aspect) + 0.5;
  const end = fillDist(framing, (SLAB_W / 2) * 1.04, (SLAB_H / 2) * 1.04, aspect);
  const dist = start * Math.pow(end / start, u);
  const target = lerp3([0, 0, 0], slabPos(OURS[0]), u);
  const lens = { aspect, near: Math.max(0.0005, dist * 0.05), far: dist + 5 };
  const eye = [target[0], target[1], target[2] + dist] as const;
  return mul(projection(framing, lens), look(eye, target, [0, 1, 0]));
}

export function blockScene(u: number, moment: SceneMoment): BlockScene {
  const t = moment.now / 1000;
  const fade = 1 - clamp(u * 5);
  const walls: Box = {
    c: [0, 0, 0],
    s: 1,
    col: scale(PINK, 0.22 * fade),
    scale: [1, 1, 1],
    a: fade * 0.5,
  };
  const transactions = Array.from({ length: GX * GY }, (_, i) => transaction(i, u, t));
  return { kind: "block", vp: blockCamera(u, moment), boxes: [walls, ...transactions] };
}
