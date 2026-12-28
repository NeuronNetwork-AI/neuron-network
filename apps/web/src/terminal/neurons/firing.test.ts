import { expect, test } from "vite-plus/test";
import { advance, atRest } from "./firing.ts";
import type { Network } from "./network.ts";

const at = { x: 0, y: 0 };
const neuron = { ...at, size: 2, twigs: [] };
const axon = { start: at, bend: at, end: at, length: 13 };
const LINE: Network = {
  neurons: [neuron, neuron, neuron],
  axons: [
    { ...axon, from: 0, to: 1 },
    { ...axon, from: 1, to: 2 },
  ],
};
const always = () => 0;
const never = () => 0.99;

test("the network starts dark, and a neuron fires straight away", () => {
  const rest = atRest(LINE);
  const fired = advance(rest, LINE, 0.01, always);

  expect(rest.glows).toEqual([0, 0, 0]);
  expect(fired.glows).toEqual([1, 0, 0]);
  expect(fired.pulses).toEqual([{ axon: 0, isBackward: false, along: 0 }]);
});

test("a pulse that reaches the next neuron lights it and travels on, not back", () => {
  const fired = advance(atRest(LINE), LINE, 0.01, always);
  const arrived = advance(fired, LINE, 0.1, always);

  expect(arrived.glows[1]).toBe(1);
  expect(arrived.pulses).toEqual([{ axon: 1, isBackward: false, along: 0 }]);
});

test("a pulse that isn't passed on ends there", () => {
  const fired = advance(atRest(LINE), LINE, 0.01, always);
  const arrived = advance(fired, LINE, 0.1, never);

  expect(arrived.pulses).toEqual([]);
});

test("a tab left in the background picks up where it was instead of jumping", () => {
  const fired = advance(atRest(LINE), LINE, 0.01, always);

  expect(advance(fired, LINE, 60, never)).toEqual(advance(fired, LINE, 0.1, never));
});
