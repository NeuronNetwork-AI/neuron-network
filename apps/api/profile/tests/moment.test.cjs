"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { momentOf, postWords, previewWords } = require("../moment.ts");

const LINES = [{ n: 40, who: null, line: "Mia came to play." }, { n: 41, who: "Mia", line: "I love the moon!" }, { n: 42, who: "Lily", line: "Welcome, Mia!" }];
const MIA = { n: 40, name: "Mia", about: "a shy cat who loves the moon", lines: LINES };
const saying = (line) => ({ ...MIA, lines: [{ n: 41, who: "Mia", line }] });

test("a visit is shown by the character's own line, or the narrator's if it said nothing", () => {
  assert.deepEqual(momentOf(MIA), { name: "Mia", about: "a shy cat who loves the moon", who: "Mia", line: "I love the moon!" });
  const quiet = momentOf({ ...MIA, lines: [LINES[2], LINES[0]] });
  assert.deepEqual([quiet.who, quiet.line], [null, "Mia came to play."]);
  assert.equal(momentOf({ ...MIA, lines: [LINES[2]] }).who, "Lily");
});

test("a line is one line of text, whatever the model put in it", () => {
  assert.equal(momentOf(saying("  I love\n\tthe   moon!\u0000\u2028 ")).line, "I love the moon!");
});

test("a visit with no words has nothing to show", () => {
  for (const lines of [[], [{ n: 41, who: "Mia", line: " \n " }]]) assert.equal(momentOf({ ...MIA, lines }), null);
});

test("a link preview's words say who it is and what it said", () => {
  assert.deepEqual(previewWords(momentOf(MIA)), {
    title: "Mia is in the live story",
    description: "Mia, a shy cat who loves the moon, said: “I love the moon!” Every word is chosen on chain.",
    alt: "Mia, a shy cat who loves the moon. Mia said: I love the moon!",
  });
  assert.deepEqual(previewWords(momentOf({ ...MIA, lines: [LINES[0]] })), {
    title: "Mia is in the live story",
    description: "Mia, a shy cat who loves the moon, came into the story. Every word is chosen on chain.",
    alt: "Mia, a shy cat who loves the moon, comes into the story. The narrator wrote: Mia came to play.",
  });
});

test("a long line is cut at a word in a preview, not in one", () => {
  const { description, alt } = previewWords(momentOf(saying("moon ".repeat(100))));
  for (const [words, most] of [[description, 200], [alt, 400]]) assert.ok(words.length <= most && words.length > most - 10 && words.endsWith("moon…"), words);
});

test("the post a reader shares starts with these words, theirs to change", () => {
  assert.equal(postWords(momentOf(MIA)), "Meet Mia, a shy cat who loves the moon. I put Mia into a story that an AI writes live on @NeuronNetworkAI, every word chosen on chain.");
});
