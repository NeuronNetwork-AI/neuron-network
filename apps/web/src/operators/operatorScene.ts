import type { FrameSize, Scene } from "../dust/scene.ts";

const MODEL_WIDE = 2.8;
const MODEL_TALL = 1.9;

export const MODEL_AT_WORK: Scene = {
  shape: "layers",
  lens: ({ width, height }: FrameSize) => ({
    x: width / 2,
    y: height / 2,
    scale: Math.min(width / MODEL_WIDE, height / MODEL_TALL),
  }),
  turn: (seconds) => [0.3 * Math.sin(seconds * 0.2) - 0.5, 0.18, 0],
};
