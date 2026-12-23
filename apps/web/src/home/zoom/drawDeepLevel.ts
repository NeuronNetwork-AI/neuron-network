import { AT_REST } from "../actionPotential.ts";
import { mul } from "../math/mat4.ts";
import { clamp, easeInOutCubic } from "../math/scalar.ts";
import { scale } from "../math/vec3.ts";
import { drawCloud } from "./drawCloud.ts";
import { OURS, PLATE_W, SLAB_W, slabPos, TARGET } from "./layout.ts";
import { sweepAt } from "./scene.ts";
import { sceneAt } from "./sceneAt.ts";
import type { Box, ChainScene, Scene, SceneMoment } from "./scene.ts";
import type { ZoomRenderer } from "./zoomRenderer.ts";

export type DeepScenes = {
  readonly scene: Scene;
  readonly next: Scene | null;
  readonly handOver: number;
  readonly whole: number;
  readonly through: number;
};

const FACE_ALPHA = [0.05, 0.12, 0.12];

const dimmed = (boxes: readonly Box[], by: number): readonly Box[] =>
  by < 1 ? boxes.map((box) => ({ ...box, col: scale(box.col, by) })) : boxes;

export function deepScenes(level: number, moment: SceneMoment): DeepScenes {
  const whole = Math.min(2, Math.floor(level));
  const through = level - whole;
  const from = whole === 0 ? 0.48 : 0.72;
  const isHandingOver = through > from && whole < 2;
  return {
    scene: sceneAt(level, moment),
    next: isHandingOver ? sceneAt(whole + 1 + 0.0001, moment) : null,
    handOver: isHandingOver ? easeInOutCubic((through - from) / (1 - from)) : 0,
    whole,
    through,
  };
}

function drawCurrent(renderer: ZoomRenderer, deep: DeepScenes, moment: SceneMoment): void {
  const { scene, whole, handOver } = deep;
  const keep = whole === 1 ? 1 - handOver : 1;
  if (scene.kind === "step") {
    if (scene.slab) renderer.drawBoxes(scene.vp, [scene.slab], 0.12);
    renderer.plate.draw(scene.vp, scene.plate, moment.framing);
    return;
  }
  const faceAlpha = (FACE_ALPHA[whole] ?? 0) * keep;
  renderer.drawBoxes(scene.vp, dimmed(scene.boxes, keep), faceAlpha);
}

function drawChainBlocks(renderer: ZoomRenderer, scene: ChainScene, t: number): void {
  drawCloud(renderer.gl, renderer.points, renderer.clouds.blocks(), {
    kind: 1,
    vp: scene.vp,
    eye: scene.eye,
    nucleus: renderer.clouds.nucleusCentre(),
    isHdr: renderer.isHdr,
    k: 3.5,
    size: 0.034,
    alpha: 1 - clamp((scene.u - 0.5) / 0.3),
    t,
    near: scene.dist * 0.05,
    expand: 1,
    wave: scene.wave,
    target: TARGET,
    iso: scene.iso,
    asm: 1,
    pulse: AT_REST,
    placed: null,
  });
}

function drawOurFaces(renderer: ZoomRenderer, deep: DeepScenes, moment: SceneMoment): void {
  const { through } = deep;
  const alpha =
    easeInOutCubic(clamp((through - 0.25) / 0.6)) *
    moment.plateDim *
    (1 - easeInOutCubic(clamp((through - 0.72) / 0.28)));
  if (alpha <= 0.001) return;
  const by = SLAB_W / PLATE_W;
  const plate = { alpha, sweep: sweepAt(moment.now / 1000) };
  OURS.forEach((ours) => {
    const c = slabPos(ours);
    const placed = [by, 0, 0, 0, 0, by, 0, 0, 0, 0, by, 0, c[0], c[1], c[2] + 0.0062, 1];
    renderer.plate.draw(mul(deep.scene.vp, placed), plate, moment.framing);
  });
}

function drawNext(renderer: ZoomRenderer, deep: DeepScenes, moment: SceneMoment): void {
  const { next, handOver } = deep;
  if (!next) return;
  if (next.kind === "step") {
    const plate = { ...next.plate, alpha: handOver * moment.plateDim };
    renderer.plate.draw(next.vp, plate, moment.framing);
    return;
  }
  const boxes = next.boxes.map((box) => ({ ...box, col: scale(box.col, handOver) }));
  renderer.drawBoxes(next.vp, boxes, 0.12 * handOver);
}

export function drawDeepLevel(renderer: ZoomRenderer, deep: DeepScenes, moment: SceneMoment) {
  drawCurrent(renderer, deep, moment);
  if (deep.scene.kind === "chain") drawChainBlocks(renderer, deep.scene, moment.now / 1000);
  if (deep.whole === 1) drawOurFaces(renderer, deep, moment);
  drawNext(renderer, deep, moment);
}
