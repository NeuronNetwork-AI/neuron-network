import { dragView, wasClick } from "./view.ts";
import type { View } from "./view.ts";

type PointerParts = {
  readonly canvas: HTMLCanvasElement;
  readonly view: View;
  readonly now: () => number;
  readonly wake: () => void;
  readonly onClick: () => void;
  readonly signal: AbortSignal;
};

function followHeld({ canvas, view, now, wake, signal }: PointerParts): void {
  let last = { x: 0, y: 0, at: 0 };
  const keep = (event: PointerEvent) => (last = { x: event.clientX, y: event.clientY, at: now() });
  const press = (event: PointerEvent) => {
    view.isDragging = true;
    view.travelled = 0;
    keep(event);
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add("is-dragging");
    wake();
  };
  const move = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    view.towardX = ((event.clientX - box.left) / box.width - 0.5) * 0.16;
    view.towardY = ((event.clientY - box.top) / box.height - 0.5) * 0.12;
    if (view.isDragging) {
      const dt = Math.max(8, now() - last.at) / 1000;
      dragView(view, event.clientX - last.x, event.clientY - last.y, dt);
      keep(event);
    }
    wake();
  };
  canvas.addEventListener("pointerdown", press, { signal });
  canvas.addEventListener("pointermove", move, { signal });
}

export function followPointer(parts: PointerParts): void {
  const { canvas, view, wake, onClick, signal } = parts;
  const leave = () => {
    view.towardX = view.towardY = 0;
    wake();
  };
  const release = () => {
    if (!view.isDragging) return;
    view.isDragging = false;
    canvas.classList.remove("is-dragging");
    if (wasClick(view)) onClick();
  };
  followHeld(parts);
  canvas.addEventListener("pointerleave", leave, { signal });
  canvas.addEventListener("pointerup", release, { signal });
  canvas.addEventListener("pointercancel", release, { signal });
}
