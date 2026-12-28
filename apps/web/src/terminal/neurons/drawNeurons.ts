import type { Activity, Pulse } from "./firing.ts";
import { pointOn } from "./network.ts";
import type { Curve, Network, Point } from "./network.ts";

export type Pen = CanvasRenderingContext2D;

const TAIL_STEPS = 9;
const TAIL_GAP = 0.028;

function trace(pen: Pen, { start, bend, end }: Curve): void {
  pen.moveTo(start.x, start.y);
  pen.quadraticCurveTo(bend.x, bend.y, end.x, end.y);
}

function strokeAll(pen: Pen, curves: readonly Curve[], width: number, alpha: number): void {
  pen.globalAlpha = alpha;
  pen.lineWidth = width;
  pen.beginPath();
  curves.forEach((curve) => trace(pen, curve));
  pen.stroke();
}

export function drawTissue(pen: Pen, { neurons, axons }: Network): void {
  strokeAll(pen, axons, 1, 0.2);
  strokeAll(
    pen,
    neurons.flatMap(({ twigs }) => twigs),
    1.1,
    0.26,
  );
  pen.globalAlpha = 0.5;
  pen.beginPath();
  neurons.forEach(({ x, y, size }) => {
    pen.moveTo(x + size, y);
    pen.arc(x, y, size, 0, 2 * Math.PI);
  });
  pen.fill();
}

export function drawGlow(pen: Pen, radius: number): void {
  const fade = pen.createRadialGradient(radius, radius, 0, radius, radius, radius);
  fade.addColorStop(0, "rgb(0 0 0 / 1)");
  fade.addColorStop(0.25, "rgb(0 0 0 / 0.42)");
  fade.addColorStop(0.55, "rgb(0 0 0 / 0.1)");
  fade.addColorStop(1, "rgb(0 0 0 / 0)");
  pen.globalCompositeOperation = "destination-in";
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 2 * radius, 2 * radius);
}

function stamp(pen: Pen, glow: CanvasImageSource, { x, y }: Point, radius: number): void {
  pen.drawImage(glow, x - radius, y - radius, 2 * radius, 2 * radius);
}

function drawPulse(pen: Pen, glow: CanvasImageSource, path: Curve, pulse: Pulse): void {
  for (let step = 0; step < TAIL_STEPS; step += 1) {
    const along = pulse.along - step * TAIL_GAP;
    if (along < 0) return;
    pen.globalAlpha = 0.75 * (1 - step / TAIL_STEPS) ** 2;
    stamp(pen, glow, pointOn(path, pulse.isBackward ? 1 - along : along), 8 - step * 0.5);
  }
}

export function drawFiring(
  pen: Pen,
  glow: CanvasImageSource,
  { neurons, axons }: Network,
  { glows, pulses }: Activity,
): void {
  neurons.forEach((neuron, index) => {
    const strength = glows[index] ?? 0;
    if (strength < 0.02) return;
    pen.globalAlpha = 0.8 * strength;
    stamp(pen, glow, neuron, 16 + 20 * strength);
  });
  pulses.forEach((pulse) => {
    const path = axons[pulse.axon];
    if (path) drawPulse(pen, glow, path, pulse);
  });
}
