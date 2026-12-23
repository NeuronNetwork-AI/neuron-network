import test from "node:test";
import assert from "node:assert/strict";
import { chatLine } from "../line.ts";
import type { LineKind } from "../line.ts";

const kept = (raw: string, { kind = "speech", ended = true }: { kind?: LineKind; ended?: boolean } = {}) => {
  const { line, keep } = chatLine(raw, kind, "Ben", ended);
  return [line, raw.slice(0, keep)];
};

test("words after the last full stop inside the quotes are part of the line", () => {
  assert.deepEqual(kept('"Come here! Look at me" Ben said. Then he ran.'), ["Come here! Look at me", '"Come here! Look at me" Ben said.']);
});

test("the sentence around a quote is let go when another quote opens before it ends", () => {
  assert.deepEqual(kept('"Hi there!" Ben said "Go. We must run.'), ["Hi there!", '"Hi there!"']);
});

test("a sentence that ends right before a quote is whole", () => {
  assert.deepEqual(kept('"Hi!" he said."Go'), ["Hi!", '"Hi!" he said.']);
});

test("a line stops where the model starts a new paragraph", () => {
  assert.deepEqual(kept("The sun rose.\nMax ran home.", { kind: "narration" }), ["The sun rose.", "The sun rose."]);
  assert.deepEqual(kept("They went home\nand slept", { kind: "narration" }), ["", ""]);
});

test("narration that talks to the reader is not used", () => {
  assert.deepEqual(kept("So, what happens next is fun.", { kind: "narration" }), ["", ""]);
});

test("speech without quotes counts when it says who speaks, in any of the usual ways", () => {
  for (const verb of ["said", "says", "replied", "asked", "exclaimed", "shouted"]) assert.equal(kept(`Ben ${verb}, let us go home.`)[0], "let us go home.");
  assert.equal(kept("ben: Hello there.")[0], "Hello there.");
});

test("speech without quotes waits for the end of its sentence while it is still being written", () => {
  assert.equal(kept("Ben: let us go", { ended: false })[0], "");
  assert.equal(kept("Ben: let us go")[0], "let us go");
});
