import { look, mul } from "../math/mat4.ts";
import { clamp, easeInOutCubic, smoothstep } from "../math/scalar.ts";
import { add, lerp3, scale } from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import { fillDist, projection } from "./camera.ts";
import { PATCH, PINK, PLATE_H, PLATE_W, SLAB_DEPTH, TEXTURE_H, TEXTURE_W } from "./layout.ts";
import type { Box, SceneMoment, StepScene } from "./scene.ts";
import { sweepAt } from "./scene.ts";

function patchOnBack(): Vec3 {
  const px = (PATCH.x0 + PATCH.w / 2) / TEXTURE_W;
  const py = (PATCH.y0 + PATCH.h / 2) / TEXTURE_H;
  return [-(px - 0.5) * PLATE_W, (0.5 - py) * PLATE_H, -SLAB_DEPTH];
}

function stepCamera(f: number, { aspect, framing }: SceneMoment) {
  const start = fillDist(framing, (PLATE_W / 2) * 1.04, (PLATE_H / 2) * 1.04, aspect);
  const patchW = ((PATCH.w / TEXTURE_W) * PLATE_W) / 2 / 0.58;
  const patchH = ((PATCH.h / TEXTURE_H) * PLATE_H) / 2 / 0.58;
  const end = fillDist(framing, patchW, patchH, aspect);
  const turn = easeInOutCubic(clamp((f - 0.15) / 0.47));
  const dive = easeInOutCubic(clamp((f - 0.58) / 0.42));
  const yaw = Math.PI * turn;
  const el = 0.22 * Math.sin(Math.PI * turn);
  const base = start * (1 - 0.05 * smoothstep(0, 0.15, f));
  const dist = base * (1 + 0.2 * Math.sin(Math.PI * turn)) * Math.pow(end / base, dive);
  const target = lerp3([0, 0, -SLAB_DEPTH * turn], patchOnBack(), dive);
  const dir: Vec3 = [Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el)];
  const eye = add(target, scale(dir, dist));
  const lens = { aspect, near: dist * 0.01, far: dist * 10 };
  const vp = mul(projection(framing, lens), look(eye, target, [0, 1, 0]));
  return { vp, eye, target, turn, dive };
}

function slabBody(turn: number, dive: number): Box | null {
  const body = Math.sin(Math.PI * Math.min(1, turn * 1.15)) * (1 - dive);
  if (body <= 0.002) return null;
  const scales: Vec3 = [PLATE_W, PLATE_H, SLAB_DEPTH];
  return { c: [0, 0, -SLAB_DEPTH / 2], s: 1, col: scale(PINK, 0.3), scale: scales, a: body };
}

export function stepScene(f: number, moment: SceneMoment): StepScene {
  const { vp, eye, target, turn, dive } = stepCamera(f, moment);
  const isBehind = eye[2] < -SLAB_DEPTH / 2;
  return {
    kind: "step",
    vp,
    look: target,
    slab: slabBody(turn, dive),
    plate: {
      alpha: moment.plateDim,
      sweep: sweepAt(moment.now / 1000),
      sweepAmp: 1 - smoothstep(0.5, 0.66, f),
      flip: isBehind ? 1 : 0,
      z: isBehind ? -SLAB_DEPTH : 0,
    },
  };
}
