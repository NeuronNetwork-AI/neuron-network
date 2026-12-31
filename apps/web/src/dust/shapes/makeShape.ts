import type { Shape } from "../shape.ts";
import type { ShapeOrder } from "../shapeOrder.ts";
import { ball } from "./ball.ts";
import { oneBlock, storyChain } from "./chainShapes.ts";
import { current } from "./current.ts";
import { ICONS } from "./icons/icons.ts";
import { layers } from "./layers.ts";
import { neuronShape } from "./neuronShape.ts";
import { pictureShape } from "./pictureShapes.ts";
import { scattered } from "./scattered.ts";
import { thread } from "./thread.ts";

export const NAMED_SHAPES = {
  ...ICONS,
  ball,
  block: oneBlock,
  chain: storyChain,
  current,
  layers,
  neuron: neuronShape,
  scattered,
  thread,
} as const;

export function makeShape(order: ShapeOrder, count: number): Shape {
  return typeof order === "string" ? NAMED_SHAPES[order](count) : pictureShape(order)(count);
}
