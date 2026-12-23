import { anchorFor } from "./anchor.ts";
import type { Point, View } from "./anchor.ts";

export type Frame = {
  readonly pin: DOMRect;
  readonly canvas: DOMRect;
  readonly math: HTMLElement;
};

function onMath({ pin, math }: Frame): Point | null {
  const cells = math.querySelectorAll(".zm-grid .is-col");
  let box = cells[Math.floor(cells.length / 2)]?.getBoundingClientRect();
  let isEquation = false;
  if (!box?.width) {
    box = math.querySelector(".zm-eq")?.getBoundingClientRect();
    isEquation = true;
  }
  if (!box?.width) return null;
  const y = isEquation ? box.top - 22 - pin.top : box.top + box.height / 2 - pin.top;
  return [box.left + box.width / 2 - pin.left, y];
}

type Sought = { readonly view: View; readonly step: number; readonly level: number };

function targetOf({ view, step, level }: Sought, frame: Frame, size: HTMLCanvasElement) {
  const anchor = anchorFor(view, step, level, {
    width: size.clientWidth,
    height: size.clientHeight,
  });
  if (anchor === "math") return onMath(frame);
  if (!anchor) return null;
  const { pin, canvas } = frame;
  return [anchor[0] + canvas.left - pin.left, anchor[1] + canvas.top - pin.top] as const;
}

export function targetInside(sought: Sought, frame: Frame, size: HTMLCanvasElement): Point | null {
  const target = targetOf(sought, frame, size);
  if (!target) return null;
  const { pin, canvas } = frame;
  const [x, y] = target;
  const isInside =
    x > canvas.left - pin.left + 8 &&
    x < canvas.right - pin.left - 8 &&
    y > canvas.top - pin.top + 8 &&
    y < canvas.bottom - pin.top - 8;
  return isInside ? target : null;
}
