import { expect, it, vi } from "vite-plus/test";
import { createDrawing } from "./drawing.ts";
import type { Moment } from "./moment.ts";
import type { Scene } from "./scene.ts";
import type { ShapeOrder } from "./shapeOrder.ts";
import type { StoredShape } from "./shapeStore.ts";

const sceneOf = (shape: ShapeOrder): Scene => ({
  shape,
  lens: () => ({ x: 0, y: 0, scale: 1 }),
  turn: () => [0, 0, 0],
});
const NEURON = sceneOf("neuron");
const CHAIN = sceneOf("chain");
const BLOCK = sceneOf("block");

function begin() {
  const shapes = new Map<ShapeOrder, StoredShape>(
    [NEURON, CHAIN, BLOCK].map(({ shape }) => [shape, { place: {}, face: {}, ink: {} }]),
  );
  const shapeNamed = (order: ShapeOrder) => shapes.get(order) ?? null;
  const nameOf = (side: Moment["from"]) =>
    side === "held" ? side : [...shapes.keys()].find((name) => shapes.get(name) === side.shape);
  const told = ({ from, to, mix }: Moment) => [nameOf(from), nameOf(to), Number(mix.toFixed(3))];
  const renderer = { draw: vi.fn(), hold: vi.fn(), store: shapeNamed };
  const canvas = document.createElement("canvas");
  const drawing = createDrawing({ canvas, first: NEURON, isStill: false }, renderer);
  const lastDrawn = () => told(renderer.draw.mock.lastCall?.[0]);
  return { drawing, lastDrawn, held: () => renderer.hold.mock.calls.map(([at]) => told(at)) };
}

it("goes straight to the newest scene from where the grains are", () => {
  const { drawing, held, lastDrawn } = begin();
  drawing.show(CHAIN);
  drawing.draw(0.45);

  drawing.show(BLOCK);
  drawing.draw(0.15);

  expect(held()).toEqual([["neuron", "chain", 0.5]]);
  expect(lastDrawn()).toEqual(["held", "block", 0.25]);
});

it("is already at the newest scene when it settles out of sight", () => {
  const { drawing, lastDrawn } = begin();
  drawing.show(CHAIN);
  drawing.draw(0.1);
  drawing.show(BLOCK);

  drawing.settle();

  expect(lastDrawn()).toEqual(["block", "block", 1]);
});
