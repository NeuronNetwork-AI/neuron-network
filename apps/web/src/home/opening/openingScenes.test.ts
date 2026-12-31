import { expect, it } from "vite-plus/test";
import { HERO_NEURON, stepScenes } from "./openingScenes.ts";

const PHONES = [
  { width: 390, height: 664 },
  { width: 430, height: 739 },
  { width: 768, height: 954 },
];
const NEURON_BELOW_ITS_CELL = 1.1;
const HEADLINE_FROM_THE_BOTTOM = 372;
const WIDEST_SHAPE = 2.8;
const [firstStep] = stepScenes(null, null);

it.each(PHONES)("draws the neuron above the headline on a $width by $height screen", (frame) => {
  const { y, scale } = HERO_NEURON.lens(frame);

  expect(y + scale * NEURON_BELOW_ITS_CELL).toBeLessThanOrEqual(
    frame.height - HEADLINE_FROM_THE_BOTTOM,
  );
});

it.each(PHONES)("draws each step in the top half of a $width by $height screen", (frame) => {
  const lens = firstStep?.lens(frame);

  expect(lens?.x).toBe(frame.width / 2);
  expect(lens?.y).toBeLessThan(frame.height * 0.35);
});

it.each([
  { width: 844, height: 342 },
  { width: 1440, height: 900 },
])("draws beside the words on a $width by $height screen", (frame) => {
  const lens = firstStep?.lens(frame);

  expect((lens?.x ?? 0) - ((lens?.scale ?? 0) * WIDEST_SHAPE) / 2).toBeGreaterThan(
    frame.width * 0.4,
  );
});
