import assert from "node:assert/strict";
import { test } from "node:test";
import { priceOf } from "../tokens/index.ts";
import { aQuestion, ask, refusedAs } from "./a-question.ts";

const askedWith = (letters: number) => ask(aQuestion({ conversation: { kind: "text", turns: [{ from: "user", text: "a".repeat(letters) }] } }));

test("a question costs 1, 2, 3 or 5 tokens by the size it is sent as", async () => {
  const prices = [];
  for (const letters of [1, 15_000, 17_000, 65_000, 66_000, 261_000, 263_000, 1_048_000]) prices.push(priceOf((await askedWith(letters)).locked));

  assert.deepEqual(prices, [1, 1, 2, 2, 3, 3, 5, 5]);
});

test("one letter more than a size holds costs the next price, and more than the largest has none", () => {
  const costs = (letters: number) => priceOf({ body: "A".repeat(letters) });

  assert.deepEqual([21_868, 21_872, 87_404, 87_408, 349_548, 349_552, 1_398_124].map(costs), [1, 2, 2, 3, 3, 5, 5]);
  assert.throws(() => costs(1_398_128), refusedAs("question-too-long"));
});
