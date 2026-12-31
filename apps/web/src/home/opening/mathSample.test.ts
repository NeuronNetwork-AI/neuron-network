import { expect, it } from "vite-plus/test";
import { parseMathSample } from "./mathSample.ts";

const MATH = { word: "Once", x: [1, -25], col: [15, 46], sum: -1135 };

it("reads the word, the numbers and their sum", () => {
  expect(parseMathSample({ math: MATH })).toEqual({
    word: "Once",
    inputs: [1, -25],
    column: [15, 46],
    sum: -1135,
  });
});

it.each([
  ["nothing", null],
  ["no math", {}],
  ["a word that isn't text", { math: { ...MATH, word: 4 } }],
  ["a sum that isn't a number", { math: { ...MATH, sum: "-1135" } }],
  ["a number that isn't one", { math: { ...MATH, x: [1, "25"] } }],
])("refuses %s", (_, value) => {
  expect(parseMathSample(value)).toBeNull();
});
