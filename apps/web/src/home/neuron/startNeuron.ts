import type { Environment } from "../environment.ts";
import { anchorsOf } from "../points/anchors.ts";
import { FIRST_POINTS } from "../points/pointsDownload.ts";
import type { Points, PointsDownload } from "../points/pointsDownload.ts";
import type { Signals } from "../signals.ts";
import { createNeuronScene } from "./neuronScene.ts";
import type { NeuronScene } from "./neuronScene.ts";
import { createNeuronState, fireNeuron } from "./neuronState.ts";
import type { NeuronState } from "./neuronState.ts";
import { drawNeuron } from "./neuronTick.ts";
import { followPointer } from "./pointer.ts";
import { createLoop } from "./wakeLoop.ts";

export type NeuronParts = {
  readonly canvas: HTMLCanvasElement;
  readonly environment: Environment;
  readonly download: PointsDownload;
  readonly signals: Signals;
  readonly isStill: boolean;
  readonly callouts: () => HTMLElement | null;
  readonly onAnchored: () => void;
  readonly onUnavailable: () => void;
};

function receivePoints(
  parts: NeuronParts,
  scene: NeuronScene,
  state: NeuronState,
  points: Points,
): void {
  if (points.failed) {
    state.isReady = false;
    parts.canvas.classList.remove("is-ready");
    parts.onUnavailable();
    return;
  }
  scene.cell.receive(points);
  if (!state.anchors && (points.got >= FIRST_POINTS || points.ended)) {
    state.anchors = anchorsOf(points.bytes, points.got);
    parts.onAnchored();
  }
  state.wake();
}

function listen(parts: NeuronParts, state: NeuronState, stop: AbortSignal): void {
  const { canvas, environment, signals } = parts;
  const restart = () => {
    state.prev = 0;
    state.wake();
  };
  const unhear = signals.onFire((word) => fireNeuron(parts, state, { isForced: false, word }));
  const unwait = signals.onIntroLeave(restart);
  stop.addEventListener("abort", unhear);
  stop.addEventListener("abort", unwait);
  followPointer({
    canvas,
    view: state.view,
    now: environment.now,
    wake: () => state.wake(),
    onClick: () => fireNeuron(parts, state, { isForced: true, word: null }),
    signal: stop,
  });
}

function createNeuron(parts: NeuronParts, scene: NeuronScene, stop: AbortSignal) {
  const { canvas, environment, download } = parts;
  const state = createNeuronState(parts);
  const loop = createLoop(environment, (now) => drawNeuron(parts, scene, state, now), stop);
  state.wake = loop.wake;
  listen(parts, state, stop);
  canvas.classList.add("is-ready");
  stop.addEventListener("abort", () => canvas.classList.remove("is-ready", "is-dragging"));
  const unfollow = download.follow((points) => receivePoints(parts, scene, state, points));
  stop.addEventListener("abort", unfollow);
  loop.watch(canvas, () => {
    state.prev = 0;
    state.wake();
  });
}

export function startNeuron(parts: NeuronParts): () => void {
  const stop = new AbortController();
  const attributes: WebGLContextAttributes = {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
  };
  const gl = parts.canvas.getContext("webgl2", attributes);
  if (!gl) {
    parts.onUnavailable();
    return () => stop.abort();
  }
  try {
    createNeuron(parts, createNeuronScene(gl, parts.environment.random, stop.signal), stop.signal);
  } catch (error) {
    parts.onUnavailable();
    console.warn("neuron:", error);
  }
  return () => stop.abort();
}
