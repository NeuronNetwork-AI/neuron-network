import type { Anchors } from "../points/anchors.ts";
import { createPlacer } from "../points/placer.ts";
import { createCalloutDrawing } from "./calloutDrawing.ts";
import { atRest, fire } from "./firing.ts";
import type { Firing } from "./firing.ts";
import type { NeuronParts } from "./startNeuron.ts";
import { restingView } from "./view.ts";
import type { View } from "./view.ts";

export type NeuronState = {
  readonly autoSpin: number;
  readonly view: View;
  readonly firing: Firing;
  readonly place: ReturnType<typeof createPlacer>;
  readonly drawCallouts: ReturnType<typeof createCalloutDrawing>;
  anchors: Anchors | null;
  isReady: boolean;
  assembleStart: number;
  prev: number;
  wake: () => void;
};

export function createNeuronState(parts: NeuronParts): NeuronState {
  const autoSpin = parts.isStill ? 0 : 0.1;
  return {
    autoSpin,
    view: restingView(autoSpin),
    firing: atRest(),
    place: createPlacer(parts.download.points),
    drawCallouts: createCalloutDrawing(parts.callouts),
    anchors: null,
    isReady: true,
    assembleStart: 0,
    prev: 0,
    wake: () => undefined,
  };
}

export function fireNeuron(
  { environment, isStill }: NeuronParts,
  state: NeuronState,
  asked: { readonly isForced: boolean; readonly word: string | null },
): void {
  const canRelay = state.anchors !== null && !isStill;
  fire(state.firing, environment.now(), { ...asked, canRelay });
  state.wake();
}
