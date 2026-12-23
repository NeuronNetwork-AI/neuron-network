import { expect, test } from "vite-plus/test";
import { minimumText } from "./holderRule.ts";
import { downloadSize, writeCommand } from "./hostingRules.ts";

const KEEP =
  "$50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.";
const FROM = "2026-12-22T14:00:00.000Z";

test("the write command names the models only when some are left out", () => {
  expect(writeCommand("write", ["A", "B"], ["A", "B"])).toBe("write");
  expect(writeCommand("write", ["A", "C"], ["A", "B", "C"])).toBe("write --models A,C");
});

test.for([
  ["no minimum", null, null, 0, "Any amount counts."],
  ["a dollar minimum", 50, null, 0, `Hold ${KEEP}`],
  ["a minimum in cents", 12.5, null, 0, `Hold ${KEEP.replace("$50", "$12.50")}`],
  [
    "a minimum still to come",
    50,
    FROM,
    Date.parse(FROM) - 1,
    `From 22 Dec, 14:00 UTC, hold ${KEEP} Until then any amount counts.`,
  ],
  ["a minimum from the moment it starts", 50, FROM, Date.parse(FROM), `Hold ${KEEP}`],
] as const)("%s is put in words", ([, minUsd, minFrom, now, expected]) => {
  expect(minimumText({ minUsd, minFrom }, now)).toBe(expected);
});

test.for([
  [365_666_711, "366 MB"],
  [4_035_751_933, "4.0 GB"],
  [1000, "1 MB"],
] as const)("a download of %i bytes reads as %s", ([bytes, expected]) => {
  expect(downloadSize(bytes)).toBe(expected);
});
