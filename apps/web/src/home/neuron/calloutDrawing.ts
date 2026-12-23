import type { Mat3 } from "../math/mat3.ts";
import type { Anchors } from "../points/anchors.ts";
import { CALLOUTS, createCalloutLayout } from "./calloutLayout.ts";
import { showCallout, showOutput } from "./calloutView.ts";
import type { CalloutMood } from "./calloutView.ts";
import { CENTRE_Y, SCALE } from "./drawCells.ts";

export type CalloutFrame = CalloutMood & {
  readonly canvas: HTMLCanvasElement;
  readonly rotation: Mat3;
  readonly anchors: Anchors | null;
  readonly isFormed: boolean;
  readonly output: { readonly word: string | null } | null;
};

export function createCalloutDrawing(box: () => HTMLElement | null) {
  const layout = createCalloutLayout();
  return (frame: CalloutFrame): void => {
    const element = box();
    const { canvas, anchors, rotation } = frame;
    if (!element || !anchors) return;
    if (frame.output) showOutput(element, frame.output.word);
    if (frame.isFormed) element.classList.add("is-on");
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const screen = { width, height, scale: SCALE, centreY: CENTRE_Y, rotation };
    CALLOUTS.forEach((key) => showCallout(element, key, layout(screen, anchors, key), frame));
  };
}
