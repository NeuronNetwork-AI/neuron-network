import type { FrameSize, Scene } from "../../dust/scene.ts";
import type { ShapeOrder } from "../../dust/shapeOrder.ts";
import { writtenPicture } from "../../dust/shapes/picture.ts";
import type { Picture } from "../../dust/shapes/picture.ts";
import type { MathSample } from "./mathSample.ts";

type Room = { readonly wide: number; readonly tall: number };

const WIDE_FROM = 1024;
const LANDSCAPE_FROM = 560;
const HERO_WORDS_TALL = 372;
const NEURON_TALL = 2.6;
const NEURON_ABOVE_ITS_CELL = 1.5;
const SMALLEST_NEURON = 72;

const hasRoomBeside = ({ width, height }: FrameSize) =>
  width >= WIDE_FROM || (width >= LANDSCAPE_FROM && width >= height);

function aboveTheHeadline({ width, height }: FrameSize) {
  const room = height - HERO_WORDS_TALL;
  const scale = Math.max(SMALLEST_NEURON, Math.min(room / NEURON_TALL, width * 0.42));
  const spare = Math.max(0, room - scale * NEURON_TALL);
  return { x: width * 0.5, y: spare / 2 + scale * NEURON_ABOVE_ITS_CELL, scale };
}

function byTheHeadline(frame: FrameSize) {
  if (!hasRoomBeside(frame)) return aboveTheHeadline(frame);
  const { width, height } = frame;
  return { x: width * 0.73, y: height * 0.53, scale: Math.min(height * 0.42, width * 0.27) };
}

const byTheStep =
  ({ wide, tall }: Room) =>
  (frame: FrameSize) => {
    const { width, height } = frame;
    return hasRoomBeside(frame)
      ? {
          x: width * 0.69,
          y: height * 0.52,
          scale: Math.min((width * 0.5) / wide, (height * 0.74) / tall),
        }
      : {
          x: width * 0.5,
          y: height * 0.3,
          scale: Math.min((width * 0.88) / wide, (height * 0.34) / tall),
        };
  };

const sway = (seconds: number) =>
  [0.42 * Math.sin(seconds * 0.11) - 0.1, 0.1 * Math.sin(seconds * 0.17), 0.05] as const;

function facing(shape: ShapeOrder, room: Room, tilt: number): Scene {
  return {
    shape,
    lens: byTheStep(room),
    turn: (seconds) => [tilt + 0.16 * Math.sin(seconds * 0.23), 0.16, 0],
  };
}

export const SCATTERED: Scene = { shape: "scattered", lens: byTheHeadline, turn: sway };
export const HERO_NEURON: Scene = { shape: "neuron", lens: byTheHeadline, turn: sway };

const MODEL = facing("layers", { wide: 2.6, tall: 1.75 }, -0.56);
const CHAIN = facing("chain", { wide: 2.8, tall: 1.9 }, -0.16);
const BLOCK = facing("block", { wide: 2.1, tall: 1.7 }, 0.38);

const textFont = () => getComputedStyle(document.body).fontFamily;

export function stepScenes(model: Picture | null, math: MathSample | null): readonly Scene[] {
  const sum = math && writtenPicture(math.sum.toLocaleString("en-US"), textFont());
  return [
    MODEL,
    CHAIN,
    BLOCK,
    model ? facing(model, { wide: 2.1, tall: 1.2 }, 0.12) : BLOCK,
    sum ? facing(sum, { wide: 2.4, tall: 1.4 }, -0.1) : BLOCK,
  ];
}
