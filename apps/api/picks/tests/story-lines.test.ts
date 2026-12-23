import test from "node:test";
import assert from "node:assert/strict";
import type { ReaderPick } from "../index.ts";
import { StoryLines } from "../story-lines.ts";
import type { StoryLine } from "../story-lines.ts";
import { found } from "../../../../tests/shared/found.ts";

const CAST = [{ id: "lily", name: "Lily" }, { id: "ben", name: "Ben" }, { id: "max", name: "Max" }];
const FIRST_TEN = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];
const firstLeft = () => 0;
const lineOf = (n: number, over: Partial<StoryLine> = {}): StoryLine => ({ type: "line", n, chapter: Math.ceil(n / 8), who: ["lily", "ben", "max"][n % 3] ?? "", kind: "speech", question: `Question ${n}?`, line: `Line ${n}.`, raw: `Line ${n}.`, ...over });
const chosen = (lines: StoryLines, wallet: string, random = firstLeft) => lines.choose(10, wallet, random)?.map((l) => l.id);

function written(count: number) {
  const lines = new StoryLines(CAST);
  for (let n = 1; n <= count; n++) lines.add(lineOf(n), String(n));
  return lines;
}
const marked = (lines: StoryLines, wallet: string, ids: string[], pick: ReaderPick) => ids.forEach((id) => lines.mark(id, wallet, pick));

test("lines are dealt in the story's order, whatever order they are drawn in", () => {
  assert.deepEqual(chosen(written(10), "ann", () => 0.99), FIRST_TEN);
  assert.deepEqual(chosen(written(20), "ann", () => 0.99), ["11", "12", "13", "14", "15", "16", "17", "18", "19", "20"]);
});

test("too few lines are no deal, and one more line makes it", () => {
  const lines = written(9);
  assert.equal(chosen(lines, "ann"), undefined);
  lines.add(lineOf(10), "10");
  assert.deepEqual(chosen(lines, "ann"), FIRST_TEN);
});

test("a wallet is never dealt a line it has answered, even with not sure", () => {
  const lines = written(20);
  marked(lines, "ann", FIRST_TEN, "not sure");
  assert.deepEqual(chosen(lines, "ann"), ["11", "12", "13", "14", "15", "16", "17", "18", "19", "20"]);
});

test("lines others have begun on come first, oldest first", () => {
  const lines = written(40);
  marked(lines, "ann", ["33", "25", "39"], "not good");
  assert.deepEqual(chosen(lines, "ben"), ["1", "2", "3", "4", "5", "6", "7", "25", "33", "39"]);
});

test("when readers have begun more than ten lines, the oldest ten of them are dealt", () => {
  const lines = written(30);
  marked(lines, "ann", ["4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"], "good");
  assert.deepEqual(chosen(lines, "ben"), ["4", "5", "6", "7", "8", "9", "10", "11", "12", "13"]);
});

test("a line stops being dealt after three readers mark it, and not sure doesn't count", () => {
  const lines = written(12);
  marked(lines, "ann", ["1", "2", "3"], "good");
  marked(lines, "ben", ["1", "2", "3"], "not good");
  marked(lines, "cat", ["1", "2"], "good");
  marked(lines, "cat", ["3"], "not sure");
  assert.deepEqual(chosen(lines, "dan"), ["3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
});

test("the newest 3,000 lines are held, and the oldest 300 of them aren't dealt", () => {
  const lines = written(3005);
  assert.deepEqual([lines.holds("5"), lines.holds("6")], [false, true]);
  assert.equal(chosen(lines, "ann")?.[0], "306");
});

test("only lines of the story are taken, each one once", () => {
  const lines = written(9);
  lines.add({ type: "pass" }, "pass");
  lines.add(lineOf(9), "9");
  assert.deepEqual([lines.holds("pass"), chosen(lines, "ann")], [false, undefined]);
});

test("a new chain starts with no lines, and its own can be dealt", () => {
  const lines = written(20);
  lines.clear();
  assert.deepEqual([lines.holds("1"), chosen(lines, "ann")], [false, undefined]);
  for (let n = 1; n <= 10; n++) lines.add(lineOf(n), `new ${n}`);
  assert.equal(chosen(lines, "ann")?.length, 10);
});

test("a line is shown with its question and up to four lines of its chapter before it", () => {
  const lines = written(10);
  const [first, sixth, ninth] = lines.shown(["1", "6", "9"]);
  assert.deepEqual(first, { n: 1, chapter: 1, who: "ben", name: "Ben", kind: "speech", question: "Question 1?", line: "Line 1.", exact: undefined, before: [] });
  assert.deepEqual(sixth?.before.map((b) => b.line), ["Line 2.", "Line 3.", "Line 4.", "Line 5."]);
  assert.deepEqual(sixth?.before[0], { who: "max", name: "Max", kind: "speech", line: "Line 2." });
  assert.deepEqual(ninth?.before, []);
});

test("a speaker is shown by the record's name, then the cast's, then their id", () => {
  const lines = new StoryLines(CAST);
  lines.add(lineOf(1, { who: "guest", name: "Zed" }), "1");
  lines.add(lineOf(2, { who: "lily" }), "2");
  lines.add(lineOf(3, { who: "guest" }), "3");
  assert.deepEqual(lines.shown(["1", "2", "3"]).map((l) => l.name), ["Zed", "Lily", "guest"]);
});

test("the model's exact words are shown only where they say more than the line", () => {
  const exactOf = (raw: string) => {
    const lines = new StoryLines(CAST);
    lines.add(lineOf(1, { line: "A kite!", raw }), "1");
    return found(lines.shown(["1"])[0]).exact;
  };
  for (const raw of ["A kite!", '"A kite"', "“A kite.”", " A kite "]) assert.equal(exactOf(raw), undefined, raw);
  assert.equal(exactOf('"A kite!" says Max.'), '"A kite!" says Max.');
});
