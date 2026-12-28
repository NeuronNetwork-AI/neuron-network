import { drawFiring, drawGlow, drawTissue } from "./drawNeurons.ts";
import type { Pen } from "./drawNeurons.ts";
import { advance, atRest } from "./firing.ts";
import { growNetwork } from "./network.ts";

const GLOW_RADIUS = 48;

type Size = { readonly width: number; readonly height: number };

function sheet({ width, height }: Size, scale: number, draw: (pen: Pen) => void, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext("2d");
  if (!pen) return canvas;
  pen.scale(scale, scale);
  pen.fillStyle = color;
  pen.strokeStyle = color;
  draw(pen);
  return canvas;
}

function glowSheet(color: string, scale: number) {
  const side = 2 * GLOW_RADIUS;
  const draw = (pen: Pen) => {
    pen.fillRect(0, 0, side, side);
    drawGlow(pen, GLOW_RADIUS);
  };
  return sheet({ width: side, height: side }, scale, draw, color);
}

function grow(canvas: HTMLCanvasElement) {
  const size = { width: canvas.clientWidth, height: canvas.clientHeight };
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const { color } = getComputedStyle(canvas);
  const network = growNetwork(size.width, size.height, Math.random);
  canvas.width = Math.round(size.width * scale);
  canvas.height = Math.round(size.height * scale);
  const tissue = sheet(size, scale, (pen) => drawTissue(pen, network), color);
  return { size, scale, network, tissue, glow: glowSheet(color, scale), activity: atRest(network) };
}

type Scene = ReturnType<typeof grow>;

function paint(pen: Pen, { size, scale, network, tissue, glow, activity }: Scene): void {
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  pen.globalAlpha = 1;
  pen.clearRect(0, 0, size.width, size.height);
  pen.drawImage(tissue, 0, 0, size.width, size.height);
  drawFiring(pen, glow, network, activity);
}

const fits = ({ size }: Scene, canvas: HTMLCanvasElement) =>
  size.width === canvas.clientWidth && size.height === canvas.clientHeight;

export function neuronPicture(canvas: HTMLCanvasElement) {
  let scene: Scene | null = null;
  return (seconds: number): void => {
    const pen = canvas.getContext("2d");
    if (!pen) return;
    const shown = scene && fits(scene, canvas) ? scene : grow(canvas);
    const activity = advance(shown.activity, shown.network, seconds, Math.random);
    scene = { ...shown, activity };
    paint(pen, scene);
  };
}
