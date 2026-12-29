import { expect, test } from "vite-plus/test";
import { cardsText } from "./cards.ts";
import { answersText, modelsText, recordedText } from "./modelAnswers.ts";
import { ago } from "./operatorFacts.ts";
import { oddText, resultOf } from "./reportResult.ts";

const SMALL = { address: "8fZ3mJ4tJ9Q2mM6Lr3B1oNqgk7kU3vW5", name: "SmolLM2", bytes: null };
const LARGE = { address: "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6ua", name: "Qwen3 4B", bytes: null };
const counts = { mode: "sample", seen: 40, run: 20, taken: 0, recorded: [LARGE.address] };
const judged = { agrees: true, disagrees: null, fault: null, slot: 4990, verdict: null };

test.for([
  ["no report of answers", null, null],
  ["an old report that ran them", { checked: true }, "checked every answer"],
  ["an old report that did not", { checked: false }, "took answers as recorded"],
  ["a node told to check none", { ...counts, mode: "none", run: 0 }, "took answers as recorded"],
  ["a node that has run none yet", { ...counts, run: 0 }, "checked no answers yet"],
  ["a node that ran all it saw", { ...counts, run: 40 }, "checked every answer"],
  ["a node that ran one of 2500", { ...counts, seen: 2500, run: 1 }, "checked 1 in 2,500 answers"],
] as const)("%s reads as such", ([, answers, expected]) => {
  expect(answersText(answers)).toBe(expected);
});

test("a model taken as recorded is named beside the ones checked", () => {
  const said = modelsText(counts, [SMALL, LARGE]);

  expect(said).toBe("checks SmolLM2 answers, takes Qwen3 4B answers as recorded");
});

test("two models taken as recorded are joined with and", () => {
  const both = { ...counts, recorded: [SMALL.address, LARGE.address] };

  expect(recordedText(both, [SMALL, LARGE])).toBe("takes SmolLM2 and Qwen3 4B answers as recorded");
});

test("answers taken before are still said once every model fits again", () => {
  const said = modelsText({ ...counts, recorded: [], taken: 1 }, [SMALL]);

  expect(said).toBe("took 1 answer as recorded before, for want of memory");
});

test.for([
  ["matches ours", {}, ["Same as ours", "same", 4990, null]],
  [
    "names a block that differs",
    { disagrees: 812 },
    ["Says it differs", "differs", 812, "not confirmed"],
  ],
  [
    "has a block that isn't ours",
    { agrees: false },
    ["Not the same as ours", "differs", 4990, "not confirmed"],
  ],
  ["has nothing to be held against", { agrees: null }, ["Not compared", "none", 4990, null]],
  [
    "has a machine that can't read a model",
    { fault: { slot: 4991, reason: "model-file" } },
    ["Can't check here", "unable", 4991, "it can't read the model's file"],
  ],
  [
    "has a machine that can't load a model",
    { fault: { slot: 4991, reason: "model-refused" } },
    ["Can't check here", "unable", 4991, "the model's file doesn't load"],
  ],
  [
    "has a machine whose cards can't start a model",
    { fault: { slot: 4991, reason: "no-card" } },
    ["Can't check here", "unable", 4991, "no card could start the model"],
  ],
  [
    "has a machine whose engine failed",
    { fault: { slot: 4991, reason: "engine" } },
    ["Can't check here", "unable", 4991, "the model stopped with an error"],
  ],
  [
    "has a fault this page doesn't know",
    { fault: { slot: 4991, reason: "constructor" } },
    ["Can't check here", "unable", 4991, "something is wrong on that machine"],
  ],
  [
    "has a fault and a block that isn't ours",
    { agrees: false, fault: { slot: 4991, reason: "engine" } },
    ["Not the same as ours", "differs", 4990, "not confirmed"],
  ],
  [
    "is backed by others",
    { verdict: { slot: 4981, kind: "shared", agree: 0 } },
    ["Says it differs", "differs", 4981, "other nodes say so too"],
  ],
  [
    "is the only one against one other",
    { verdict: { slot: 4981, kind: "odd", agree: 1 } },
    ["Odd one out", "differs", 4981, "1 other node got ours"],
  ],
] as const)("a report that %s gets its result", ([, changes, [text, kind, block, note]]) => {
  expect(resultOf({ ...judged, ...changes })).toEqual({ text, kind, block, note });
});

test("a node that was never the odd one out has no line about it", () => {
  expect(oddText({ odd: { at: [], after: 3 } })).toBeNull();
});

test("one block in the odd list is written in the singular", () => {
  const said = oddText({ odd: { at: [4981], after: 1 } });

  expect(said).toBe("At block 4,981. A node is taken off the list at 1 block.");
});

test.for([
  ["memory between two whole numbers of GB", 1, 11.5 * 2 ** 30, "1 GPU (12 GB)"],
  ["over a thousand GB", 64, 1536 * 2 ** 30, "64 GPUs (1,536 GB)"],
  ["cards whose memory isn't said", 3, 0, "3 GPUs"],
] as const)("%s reads as such", ([, cards, cardBytes, expected]) => {
  expect(cardsText({ cards, cardBytes, shared: false })).toBe(expected);
});

test.for([
  [59_999, "Just now"],
  [59 * 60_000, "59 min ago"],
  [47 * 3_600_000, "47 h ago"],
  [48 * 3_600_000, "2 days ago"],
] as const)("%i milliseconds ago reads as %s", ([milliseconds, expected]) => {
  expect(ago(milliseconds)).toBe(expected);
});
