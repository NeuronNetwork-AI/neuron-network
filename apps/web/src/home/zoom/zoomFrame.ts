import { clamp } from "../math/scalar.ts";
import { createPlacer } from "../points/placer.ts";
import type { PointsDownload } from "../points/pointsDownload.ts";
import type { Look } from "../gl/passes.ts";
import { deepScenes, drawDeepLevel } from "./drawDeepLevel.ts";
import { drawNeuronLevel } from "./drawNeuronLevel.ts";
import type { View } from "./pointer/anchor.ts";
import type { SceneMoment } from "./scene.ts";
import type { ZoomRenderer } from "./zoomRenderer.ts";

const ASSEMBLY_MS = 2600;
const REST_BETWEEN_MS = 6500;
const BLOOM: Look = { exposure: 1.25, bloom: 0.85, widths: [1, 1, 1] };

export type Pulse = { start: number; lastFire: number; assembleStart: number };

export type Drawn = { readonly view: View; readonly confirmed: number };

type Levels = {
  readonly renderer: ZoomRenderer;
  readonly place: ReturnType<typeof createPlacer>;
};

function neuronLevel(levels: Levels, level: number, moment: SceneMoment, pulse: Pulse): Drawn {
  const { now } = moment;
  if (!pulse.assembleStart) pulse.assembleStart = now;
  const assembled = clamp((now - pulse.assembleStart) / ASSEMBLY_MS);
  if (assembled >= 1 && now - pulse.lastFire > REST_BETWEEN_MS) {
    pulse.start = now;
    pulse.lastFire = now;
  }
  const placed = levels.place(now, false);
  const neuron = { ...moment, level, assembled, pulseStart: pulse.start, placed };
  const { vp } = drawNeuronLevel(levels.renderer, neuron);
  return { view: { vp, scene: null, next: null }, confirmed: 140 };
}

function deepLevel({ renderer }: Levels, level: number, moment: SceneMoment): Drawn {
  const deep = deepScenes(level - 1, moment);
  drawDeepLevel(renderer, deep, moment);
  const { scene, next } = deep;
  const confirmed = scene.kind === "chain" ? scene.confirmed : 140;
  return { view: { vp: scene.vp, scene, next }, confirmed };
}

export function createLevels(renderer: ZoomRenderer, download: PointsDownload) {
  const levels = { renderer, place: createPlacer(download.points) };
  return (level: number, moment: SceneMoment, pulse: Pulse): Drawn => {
    const { gl, bloom } = renderer;
    const { width, height } = gl.canvas;
    const targets = bloom ? renderer.targets(width, height) : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets ? targets.scene.frame : null);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const drawn =
      level < 1 ? neuronLevel(levels, level, moment, pulse) : deepLevel(levels, level, moment);
    gl.disable(gl.BLEND);
    if (bloom && targets) bloom(targets, BLOOM, () => undefined);
    return drawn;
  };
}
