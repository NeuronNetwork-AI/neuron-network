"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Activity } = require("../activity.ts");

const NOW = "2026-12-12T12:00:00.000Z";
const activity = () => new Activity(() => Date.parse(NOW));

test("a wallet's questions are counted, and each shows its answer once it has one", () => {
  const kept = activity();
  kept.noteAsk({ type: "asked", id: "q1", wallet: "w", to: "lily", text: "What is your favourite star?", at: "2026-12-10T00:00:00.000Z" });
  kept.noteAsk({ type: "answered", id: "q1", wallet: "w", n: 77, line: "The bright one." });
  kept.noteAsk({ type: "asked", id: "q2", wallet: "w", to: "ben", text: "Do you like kites?" });
  kept.noteAsk({ type: "unanswered", id: "q2", wallet: "w" });
  assert.deepEqual(kept.of("w").questions, {
    asked: 2,
    answered: 1,
    recent: [
      { id: "q1", to: "lily", text: "What is your favourite star?", at: "2026-12-10T00:00:00.000Z", n: 77, line: "The bright one." },
      { id: "q2", to: "ben", text: "Do you like kites?", at: NOW },
    ],
  });
});

test("the latest ten questions are kept, and an answer to an older one still counts", () => {
  const kept = activity();
  for (let i = 0; i < 11; i++) kept.noteAsk({ type: "asked", id: `q${i}`, wallet: "w", to: "lily", text: "Why?" });
  kept.noteAsk({ type: "answered", id: "q0", wallet: "w", n: 5, line: "Because." });
  const { asked, answered, recent } = kept.of("w").questions;
  assert.deepEqual([asked, answered, recent.map(({ id }) => id)], [11, 1, ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10"]]);
});

test("a line marked not sure isn't counted as marked", () => {
  const kept = activity();
  kept.notePicks("w", [{ pick: "good" }, { pick: "not good" }, { pick: "not sure" }]);
  assert.deepEqual(kept.of("w").picks, { sheets: 1, marked: 2 });
});

test("a wallet that did nothing has nothing", () => {
  const kept = activity();
  assert.deepEqual([kept.has("w"), kept.of("w").questions.asked, kept.of("w").picks.sheets, kept.has("w")], [false, 0, 0, false]);
});
