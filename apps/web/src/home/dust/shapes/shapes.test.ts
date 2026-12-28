import { describe, expect, it } from "vite-plus/test";
import type { MakeShape, Shape } from "../shape.ts";
import { oneBlock, storyChain } from "./chainShapes.ts";
import { layers } from "./layers.ts";
import { neuronShape } from "./neuronShape.ts";
import { pictureShape } from "./pictureShapes.ts";
import { scattered } from "./scattered.ts";
import { thread } from "./thread.ts";

const COUNT = 4096;
const isHaze = (index: number) => index % 4 === 0;

const HALF_LIT = {
  width: 2,
  height: 1,
  data: new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]),
};

const SHAPES: readonly (readonly [string, MakeShape])[] = [
  ["the neuron", neuronShape],
  ["scattered dust", scattered],
  ["the layers of the model", layers],
  ["the chain", storyChain],
  ["a block", oneBlock],
  ["the story's thread", thread],
  ["a picture", pictureShape(HALF_LIT)],
];

function placesOf({ place }: Shape) {
  return Array.from({ length: place.length / 4 }, (_, index) => ({
    index,
    x: place[index * 4] ?? 0,
    y: place[index * 4 + 1] ?? 0,
  })).filter(({ index }) => !isHaze(index));
}

describe.each(SHAPES)("%s", (_, make) => {
  it("gives every grain a place, a face and a colour", () => {
    const { place, face, ink } = make(COUNT);

    expect([place.length, face.length, ink.length]).toEqual([16_384, 16_384, 16_384]);
    expect([...place, ...face, ...ink].every(Number.isFinite)).toBe(true);
  });

  it("is the same each time it is made", () => {
    expect(make(COUNT)).toEqual(make(COUNT));
  });
});

it("draws the chain as 140 blocks with space between them", () => {
  const spots = placesOf(storyChain(COUNT * 4)).map(({ x, y }) => [x / 0.19 + 6.5, 4.5 - y / 0.17]);
  const blocks = new Set(spots.map((spot) => spot.map(Math.round).join()));
  const isInBlock = (along: number) => Math.abs(along - Math.round(along)) < 0.32;

  expect(blocks.size).toBe(140);
  expect(spots.every((spot) => spot.every(isInBlock))).toBe(true);
});

it("puts a picture's dust only where the picture is lit", () => {
  const { place, ink } = pictureShape(HALF_LIT)(COUNT);

  const lit = placesOf({ place, face: ink, ink }).filter(({ index }) => (ink[index * 4] ?? 0) > 0);

  expect(lit.length).toBeGreaterThan(3000);
  expect(lit.every(({ x }) => x <= 0)).toBe(true);
});
