import type { FrameSize, Scene } from "../../dust/scene.ts";
import type { ShapeOrder } from "../../dust/shapeOrder.ts";

type Room = { readonly wide: number; readonly tall: number };

const SHARE_OF_THE_FRAME = 0.88;

const inTheMiddle =
  ({ wide, tall }: Room) =>
  ({ width, height }: FrameSize) => ({
    x: width / 2,
    y: height / 2,
    scale: SHARE_OF_THE_FRAME * Math.min(width / wide, height / tall),
  });

function swaying(shape: ShapeOrder, room: Room, tilt: number): Scene {
  return {
    shape,
    lens: inTheMiddle(room),
    turn: (seconds) => [tilt + 0.2 * Math.sin(seconds * 0.23), 0.16, 0],
  };
}

const CHAIN = swaying("chain", { wide: 2.8, tall: 1.9 }, -0.3);
const SEALED_BALL = swaying("ball", { wide: 2.2, tall: 2.2 }, 0);
const SERVERS = swaying("block", { wide: 2, tall: 1.7 }, 0.42);
const NEURON = swaying("neuron", { wide: 2.3, tall: 3 }, -0.1);

export const GOAL = NEURON;
export const STAGE_SCENES = [CHAIN, SEALED_BALL, SERVERS, NEURON] as const;
