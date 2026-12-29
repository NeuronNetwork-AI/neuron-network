import assert from "node:assert/strict";
import test from "node:test";
import { countedOk, countedWithTakenOk, shownAnswers } from "../answers.ts";

const [SMALL, LARGE] = ["GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB", "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"]; // gitleaks:allow (public addresses)
const FROM = 1000;
const ALL = { mode: "all", from: 1100, seen: 7, run: 7 };
const PICKED = { mode: "picked", from: 1100, seen: 7, run: 1 };
const NONE = { mode: "none", seen: 7, run: 0 };

const COUNTED: [what: string, answers: unknown, isRead: boolean][] = [
  ["all of them", ALL, true],
  ["some picked", PICKED, true],
  ["none of them", NONE, true],
  ["more run than seen", { ...PICKED, seen: 5, run: 6 }, false],
  ["all, with some missing", { ...ALL, run: 3 }, false],
  ["none, with one run", { ...NONE, run: 1 }, false],
  ["none, from a block", { ...NONE, from: 1100 }, false],
  ["picked from no block", { mode: "picked", seen: 7, run: 1 }, false],
  ["picked from before its own start", { ...PICKED, from: 999 }, false],
  ["a mode of its own", { ...PICKED, mode: "some" }, false],
  ["part of an answer", { ...PICKED, seen: 7.5 }, false],
  ["a field of its own", { ...PICKED, extra: 1 }, false],
  ["a yes alone", { checked: true, from: 1100 }, false],
  ["some taken as recorded", { ...ALL, taken: 5 }, false],
];
for (const [what, answers, isRead] of COUNTED) {
  test(`a count of ${what} is ${isRead ? "read" : "refused"}`, () => {
    assert.equal(countedOk(answers, FROM), isRead);
  });
}

const TAKEN: [what: string, answers: unknown, isRead: boolean][] = [
  ["one model", { ...ALL, taken: 5, recorded: [LARGE] }, true],
  ["two models", { ...PICKED, taken: 9, recorded: [SMALL, LARGE] }, true],
  ["models it doesn't name", { ...ALL, taken: 5 }, true],
  ["models but no number of answers", { ...ALL, recorded: [LARGE] }, false],
  ["a negative number of answers", { ...ALL, taken: -1, recorded: [LARGE] }, false],
  ["an empty list of models", { ...ALL, taken: 5, recorded: [] }, false],
  ["one model twice", { ...ALL, taken: 5, recorded: [LARGE, LARGE] }, false],
  ["a model that is a path", { ...ALL, taken: 5, recorded: ["/Users/someone"] }, false],
  ["a model outside a list", { ...ALL, taken: 5, recorded: LARGE }, false],
  ["a model where none are run", { ...NONE, taken: 5, recorded: [LARGE] }, false],
];
for (const [what, answers, isRead] of TAKEN) {
  test(`answers taken as recorded for ${what} are ${isRead ? "read" : "refused"}`, () => {
    assert.equal(countedWithTakenOk(answers, FROM), isRead);
  });
}

test("the list shows every count, and nothing taken where a report says nothing of it", () => {
  assert.deepEqual(shownAnswers({ mode: "none", seen: 7, run: 0 }), { mode: "none", from: null, seen: 7, run: 0, taken: 0, recorded: [] });
  assert.deepEqual(shownAnswers({ mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: [LARGE] }), { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: [LARGE] });
});
