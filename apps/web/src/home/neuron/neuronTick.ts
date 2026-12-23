import { fitCanvas } from "../gl/fitCanvas.ts";
import { isBehindIntro } from "../signals.ts";
import { drawCells } from "./drawCells.ts";
import { arrive, isDueToFire, isIncoming, isStirring, outputChange } from "./firing.ts";
import { shotOf, sparksInFlight } from "./neuronFrame.ts";
import type { NeuronScene } from "./neuronScene.ts";
import { fireNeuron } from "./neuronState.ts";
import type { NeuronState } from "./neuronState.ts";
import type { NeuronParts } from "./startNeuron.ts";
import { isMoving, stepView } from "./view.ts";

const ASSEMBLY_MS = 2600;

function assembledAt({ isStill }: NeuronParts, state: NeuronState, now: number): number {
  if (!state.assembleStart && state.anchors) state.assembleStart = now;
  if (!state.assembleStart) return 0;
  return isStill ? 1 : Math.min(1, (now - state.assembleStart) / ASSEMBLY_MS);
}

function advance(parts: NeuronParts, state: NeuronState, now: number) {
  const { isStill } = parts;
  const assembled = assembledAt(parts, state, now);
  const dt = state.prev ? Math.min(now - state.prev, 50) / 1000 : 0;
  state.prev = now;
  const placed = state.place(now, isStill);
  stepView(state.view, dt, state.autoSpin);
  if (!isStill && assembled >= 1 && isDueToFire(state.firing, now)) {
    fireNeuron(parts, state, { isForced: false, word: null });
  }
  arrive(state.firing, now);
  return { now, assembled, placed, isStill };
}

export function drawNeuron(
  parts: NeuronParts,
  scene: NeuronScene,
  state: NeuronState,
  now: number,
): void {
  const { canvas, isStill } = parts;
  if (!state.isReady || isBehindIntro(canvas)) return;
  const { view, firing, anchors } = state;
  const moment = advance(parts, state, now);
  const output = parts.callouts() ? outputChange(firing, now) : null;
  const dpr = fitCanvas(canvas, window.devicePixelRatio);
  const sparkCount = sparksInFlight(scene.sparkData, firing, anchors, now);
  const shot = shotOf(moment, { view, firing, canvas, sparkCount, dpr });
  drawCells(scene, shot);
  state.drawCallouts({
    canvas,
    rotation: shot.rotation,
    anchors,
    output,
    isFormed: moment.assembled >= 1 && moment.placed.placed > scene.cell.count * 0.3,
    isIncoming: isIncoming(firing, now),
    isFlashing: now < firing.flashUntil,
  });
  if (!isStill || isStirring(firing, now) || isMoving(view)) state.wake();
}
