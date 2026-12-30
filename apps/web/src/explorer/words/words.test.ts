import { expect, test } from "vite-plus/test";
import { numeric } from "../decode/value.ts";
import type { Value } from "../decode/value.ts";
import { num, sol } from "../format/numbers.ts";
import { ago } from "../format/time.ts";
import { createDirectory } from "../programs/labels.ts";
import { describe } from "./describe.ts";
import { foldRows } from "./foldRows.ts";
import { textOf } from "./parts.ts";
import { shownValue } from "./shownValue.ts";

const context = { onDevnet: true, shared: false, promptOf: () => null };
const show = (value: Value, name: string, decimals?: number) =>
  shownValue(value, name, { directory: createDirectory(), decimals });

test("a transaction not fetched yet says it is still loading", () => {
  const { kind, parts } = describe(undefined, context);

  expect([kind, textOf(parts)]).toEqual([
    "Loading",
    "Still loading (the network is busy). It fills in on the next refresh.",
  ]);
});

test("a transaction with no model instruction says so", () => {
  const { parts } = describe({ instruction: undefined, said: undefined }, context);

  expect(textOf(parts)).toBe("Not a language model transaction");
});

test("shows an amount with its token's decimals and the raw number", () => {
  expect(show(numeric(1_234_567_890n), "amount", 6)).toEqual({
    kind: "money",
    amount: "1,234.56789",
    raw: "1,234,567,890",
  });
});

test("keeps every digit of a 64-bit number", () => {
  expect(show(numeric(18_446_744_073_709_551_615n), "nonce")).toEqual({
    kind: "text",
    text: "18,446,744,073,709,551,615",
  });
});

test("shows a period of a week as one", () => {
  expect(show(numeric(604_800n), "challenge_period")).toEqual({
    kind: "seconds",
    text: "604,800 s",
    aside: "(1 week)",
  });
});

test("shows a date field as a time", () => {
  expect(show(numeric(1_700_000_000n), "created_at")).toEqual({
    kind: "time",
    unix: 1_700_000_000,
  });
});

test("counts the slots of a list that hold something", () => {
  const slot = (value: number): Value => ({
    kind: "struct",
    fields: [{ name: "a", value: numeric(value) }],
  });

  expect(show({ kind: "list", items: [slot(0), slot(2)] }, "payees")).toEqual({
    kind: "inUse",
    text: "1 of 2 in use",
  });
});

test.each([
  [30, "30s ago"],
  [120, "2m ago"],
  [7200, "2h ago"],
  [172_800, "2d ago"],
  [-50, "0s ago"],
])("a moment %i seconds old reads %s", (age, words) => {
  expect(ago(1_000_000, (1_000_000 + age) * 1000)).toBe(words);
});

test("writes lamports as SOL without trailing zeros", () => {
  expect([sol(1_500_000_000), sol(5000), sol(0)]).toEqual(["1.5 SOL", "0.000005 SOL", "0 SOL"]);
});

test("keeps every digit of an amount too large for a number", () => {
  expect(sol(18_446_744_073_709_551_615n)).toBe("18446744073.709551615 SOL");
  expect(num(18_446_744_073_709_551_615n)).toBe("18,446,744,073,709,551,615");
});

test("folds rows that say the same thing only while they follow each other", () => {
  const runs = foldRows(["a", "a", "b", "a"], (row) => row);

  expect(runs.map((run) => [run.row, run.firstIndex, run.lastIndex, run.count])).toEqual([
    ["a", 0, 1, 2],
    ["b", 2, 2, 1],
    ["a", 3, 3, 1],
  ]);
});
