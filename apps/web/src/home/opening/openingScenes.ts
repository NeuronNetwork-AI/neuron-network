import type { FrameSize, Scene } from "../dust/scene.ts";
import type { MakeShape } from "../dust/shape.ts";
import { oneBlock, storyChain } from "../dust/shapes/chainShapes.ts";
import { layers } from "../dust/shapes/layers.ts";
import { neuronShape } from "../dust/shapes/neuronShape.ts";
import { pictureShape, writtenPicture } from "../dust/shapes/pictureShapes.ts";
import type { Picture } from "../dust/shapes/pictureShapes.ts";
import { scattered } from "../dust/shapes/scattered.ts";
import type { MathSample } from "./mathSample.ts";

type Room = { readonly wide: number; readonly tall: number };

const WIDE_FROM = 1024;

function besideTheHeadline({ width, height }: FrameSize) {
  return width >= WIDE_FROM
    ? { x: width * 0.73, y: height * 0.53, scale: Math.min(height * 0.42, width * 0.27) }
    : { x: width * 0.58, y: height * 0.76, scale: Math.min(height * 0.25, width * 0.44) };
}

const besideTheStep =
  ({ wide, tall }: Room) =>
  ({ width, height }: FrameSize) =>
    width >= WIDE_FROM
      ? {
          x: width * 0.69,
          y: height * 0.52,
          scale: Math.min((width * 0.5) / wide, (height * 0.74) / tall),
        }
      : {
          x: width * 0.5,
          y: height * 0.35,
          scale: Math.min((width * 0.88) / wide, (height * 0.36) / tall),
        };

const sway = (seconds: number) =>
  [0.42 * Math.sin(seconds * 0.11) - 0.1, 0.1 * Math.sin(seconds * 0.17), 0.05] as const;

function facing(make: MakeShape, room: Room, tilt: number): Scene {
  return {
    make,
    lens: besideTheStep(room),
    turn: (seconds) => [tilt + 0.16 * Math.sin(seconds * 0.23), 0.16, 0],
  };
}

export const SCATTERED: Scene = { make: scattered, lens: besideTheHeadline, turn: sway };
export const HERO_NEURON: Scene = { make: neuronShape, lens: besideTheHeadline, turn: sway };

const MODEL = facing(layers, { wide: 2.3, tall: 1.9 }, -0.34);
const CHAIN = facing(storyChain, { wide: 2.8, tall: 1.9 }, -0.16);
const BLOCK = facing(oneBlock, { wide: 2.1, tall: 1.7 }, 0.38);

const textFont = () => getComputedStyle(document.body).fontFamily;

export function stepScenes(model: Picture | null, math: MathSample | null): readonly Scene[] {
  const sum = math && writtenPicture(math.sum.toLocaleString("en-US"), textFont());
  return [
    MODEL,
    CHAIN,
    BLOCK,
    model ? facing(pictureShape(model), { wide: 2.1, tall: 1.2 }, 0.12) : BLOCK,
    sum ? facing(pictureShape(sum), { wide: 2.4, tall: 1.4 }, -0.1) : BLOCK,
  ];
}
