import type { FrameSize, Scene } from "../../dust/scene.ts";
import type { ShapeOrder } from "../../dust/shapeOrder.ts";
import { CURRENT_STEPS, NEXT_STEPS } from "./comingSteps.ts";
import { LATER_STEPS } from "./laterSteps.ts";
import { MILESTONE_STEPS } from "./milestoneSteps.ts";

type Room = { readonly wide: number; readonly tall: number };

const SHARE_OF_THE_FRAME = 0.88;
const ICON_ROOM: Room = { wide: 2.2, tall: 2.2 };

const inTheMiddle =
  ({ wide, tall }: Room) =>
  ({ width, height }: FrameSize) => ({
    x: width / 2,
    y: height / 2,
    scale: SHARE_OF_THE_FRAME * Math.min(width / wide, height / tall),
  });

function swaying(shape: ShapeOrder, room: Room): Scene {
  return {
    shape,
    lens: inTheMiddle(room),
    turn: (seconds) => [0.38 * Math.sin(seconds * 0.35) - 0.12, 0.24, 0],
  };
}

export const ROAD_STEPS = [...MILESTONE_STEPS, ...LATER_STEPS, ...CURRENT_STEPS, ...NEXT_STEPS];
export const GOAL = swaying("neuron", { wide: 2.3, tall: 3 });
export const ROAD_SCENES: readonly Scene[] = [
  ...ROAD_STEPS.map(({ icon }) => swaying(icon, ICON_ROOM)),
  GOAL,
];
