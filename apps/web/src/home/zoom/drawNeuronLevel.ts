import { AT_REST, pulseAt } from "../actionPotential.ts";
import { clamp, easeInOutCubic, smoothstep } from "../math/scalar.ts";
import { scale } from "../math/vec3.ts";
import type { Placed } from "../points/placer.ts";
import { approachCamera } from "./approach.ts";
import { drawCloud } from "./drawCloud.ts";
import type { CloudShot } from "./drawCloud.ts";
import { CELL_BODY, TARGET } from "./layout.ts";
import { sceneAt } from "./sceneAt.ts";
import type { Box, SceneMoment } from "./scene.ts";
import { sparkStrength } from "./spark.ts";
import type { ZoomRenderer } from "./zoomRenderer.ts";

export type NeuronMoment = SceneMoment & {
  readonly level: number;
  readonly assembled: number;
  readonly pulseStart: number;
  readonly placed: Placed;
};

type Camera = ReturnType<typeof approachCamera>;

const BLOCKS = { k: 3.5, size: 0.034, alpha: 1, near: 0.3, asm: 1, pulse: AT_REST, placed: null };

function neuronShot(renderer: ZoomRenderer, camera: Camera, moment: NeuronMoment): CloudShot {
  const { level, now, pulseStart, assembled, placed } = moment;
  return {
    kind: 0,
    vp: camera.vp,
    eye: camera.eye,
    nucleus: renderer.clouds.nucleusCentre(),
    isHdr: renderer.isHdr,
    k: CELL_BODY,
    size: CELL_BODY * 0.012,
    alpha: 1 - easeInOutCubic(clamp((level - 0.5) / 0.3)),
    t: now / 1000,
    near: camera.dist * 0.12,
    expand: clamp((level - 0.4) / 0.4),
    wave: 999,
    target: TARGET,
    iso: 1,
    asm: assembled,
    pulse: pulseAt(now, pulseStart),
    placed,
  };
}

type Burst = { readonly pour: number; readonly landed: number };

function drawBurst(renderer: ZoomRenderer, camera: Camera, now: number, { pour, landed }: Burst) {
  const t = now / 1000;
  drawCloud(renderer.gl, renderer.points, renderer.clouds.blocks(), {
    ...BLOCKS,
    kind: 1,
    vp: camera.vp,
    eye: camera.eye,
    nucleus: renderer.clouds.nucleusCentre(),
    isHdr: renderer.isHdr,
    t,
    expand: pour,
    wave: landed > 0 ? Math.floor((t * 6) % 160) : -100,
    target: landed > 0.5 ? TARGET : -1,
    iso: 1,
  });
}

export function landedBoxes(boxes: readonly Box[], pour: number) {
  let sum = 0;
  const landing = boxes.map((box) => {
    const reach = Math.hypot(...box.c) / 4.6;
    const landsAt = 0.25 + (1 + reach * 0.6 + 0.075) / 2.6;
    const landed = smoothstep(landsAt - 0.04, landsAt + 0.08, pour);
    sum += landed;
    return { ...box, col: scale(box.col, landed) };
  });
  return { boxes: landing, faceAlpha: 0.05 * (sum / Math.max(1, boxes.length)) };
}

export function drawNeuronLevel(renderer: ZoomRenderer, moment: NeuronMoment) {
  const camera = approachCamera(moment.level, moment);
  const shot = neuronShot(renderer, camera, moment);
  drawCloud(renderer.gl, renderer.points, renderer.clouds.neuron(), shot);
  const pour = shot.expand;
  const highlight = easeInOutCubic(clamp((moment.level - 0.93) / 0.07));
  if (pour > 0) drawBurst(renderer, camera, moment.now, { pour, landed: highlight });
  renderer.spark(camera.vp, sparkStrength(pour));
  if (pour > 0.5) {
    const chain = sceneAt(0.0001, { ...moment, calm: 1 - highlight });
    if (chain.kind === "chain") {
      const { boxes, faceAlpha } = landedBoxes(chain.boxes, pour);
      renderer.drawBoxes(camera.vp, boxes, faceAlpha);
    }
  }
  return camera;
}
