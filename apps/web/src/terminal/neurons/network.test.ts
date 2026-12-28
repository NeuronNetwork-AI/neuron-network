import { expect, test } from "vite-plus/test";
import { growNetwork, pointOn } from "./network.ts";

const inTheMiddle = () => 0.5;

test("a small area gets a neuron in each quarter, joined around the edge", () => {
  const { neurons, axons } = growNetwork(300, 300, inTheMiddle);

  expect(neurons.map(({ x, y }) => [x, y])).toEqual([
    [75, 75],
    [225, 75],
    [75, 225],
    [225, 225],
  ]);
  expect(axons.map(({ from, to, length }) => [from, to, length])).toEqual([
    [0, 1, 150],
    [0, 2, 150],
    [1, 3, 150],
    [2, 3, 150],
  ]);
});

test("an area with no size still grows a network that can be drawn", () => {
  const { neurons, axons } = growNetwork(0, 0, inTheMiddle);

  expect(neurons).toHaveLength(4);
  expect(axons.every(({ length }) => length === 1)).toBe(true);
});

test("a point along a curve starts at one end, bends, and finishes at the other", () => {
  const curve = { start: { x: 0, y: 0 }, bend: { x: 10, y: 20 }, end: { x: 20, y: 0 } };

  expect(pointOn(curve, 0)).toEqual({ x: 0, y: 0 });
  expect(pointOn(curve, 0.5)).toEqual({ x: 10, y: 10 });
  expect(pointOn(curve, 1)).toEqual({ x: 20, y: 0 });
});
