import { expect, test } from "vite-plus/test";
import { amount, span, times } from "./words.ts";

test.for([
  ["1000", 9, "0.000001"],
  ["12500000000", 9, "12.5"],
  ["1234567000000", 6, "1,234,567"],
  ["000", 6, "0"],
  ["12000", 0, "12,000"],
  [null, 9, "0"],
] as const)("%s units with %s decimals are written %s", ([raw, decimals, written]) => {
  expect(amount(raw, decimals)).toBe(written);
});

test.for([
  [0, "1 second"],
  [89, "89 seconds"],
  [90, "2 minutes"],
  [5_400, "2 hours"],
  [129_600, "2 days"],
])("%s seconds are called %s", ([seconds, words]) => {
  expect(span(Number(seconds))).toBe(words);
});

test("counts of one and two have their own words", () => {
  expect([times(1), times(2), times(1_200)]).toEqual(["once", "twice", "1,200 times"]);
});
