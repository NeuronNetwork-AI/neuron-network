import type { Orbit } from "./camera.ts";
import { dragOrbit } from "./camera.ts";

export function followDrag(
  canvas: HTMLCanvasElement,
  orbit: Orbit,
  now: () => number,
  signal: AbortSignal,
) {
  let held = { isDragging: false, x: 0, y: 0, at: 0 };
  const keep = (event: PointerEvent) =>
    (held = { isDragging: true, x: event.clientX, y: event.clientY, at: now() });
  const press = (event: PointerEvent) => {
    keep(event);
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add("is-dragging");
  };
  const move = (event: PointerEvent) => {
    if (!held.isDragging) return;
    const dt = Math.max(8, now() - held.at) / 1000;
    dragOrbit(orbit, event.clientX - held.x, event.clientY - held.y, dt);
    keep(event);
  };
  const release = () => {
    held.isDragging = false;
    canvas.classList.remove("is-dragging");
  };
  canvas.addEventListener("pointerdown", press, { signal });
  canvas.addEventListener("pointermove", move, { signal });
  canvas.addEventListener("pointerup", release, { signal });
  canvas.addEventListener("pointercancel", release, { signal });
  return () => held.isDragging;
}
