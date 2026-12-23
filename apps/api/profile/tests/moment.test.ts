import test from "node:test";
import assert from "node:assert/strict";
import { momentOf, postWords, previewWords } from "../moment.ts";
import { found } from "../../../../tests/shared/found.ts";

const CAME = { n: 40, who: null, line: "Mia came to play." };
const WELCOMED = { n: 42, who: "Lily", line: "Welcome, Mia!" };
const LINES = [CAME, { n: 41, who: "Mia", line: "I love the moon!" }, WELCOMED];
const MIA = { n: 40, name: "Mia", about: "a shy cat who loves the moon", lines: LINES };
const saying = (line: string) => ({ ...MIA, lines: [{ n: 41, who: "Mia", line }] });

test("a visit is shown by the character's own line, or the narrator's if it said nothing", () => {
  assert.deepEqual(momentOf(MIA), { name: "Mia", about: "a shy cat who loves the moon", who: "Mia", line: "I love the moon!" });
  const quiet = found(momentOf({ ...MIA, lines: [WELCOMED, CAME] }));
  assert.deepEqual([quiet.who, quiet.line], [null, "Mia came to play."]);
  assert.equal(momentOf({ ...MIA, lines: [WELCOMED] })?.who, "Lily");
});

test("a line is one line of text, whatever the model put in it", () => {
  assert.equal(momentOf(saying("  I love\n\tthe   moon!\u0000\u2028 "))?.line, "I love the moon!");
});

test("a visit with no words has nothing to show", () => {
  for (const lines of [[], [{ n: 41, who: "Mia", line: " \n " }]]) assert.equal(momentOf({ ...MIA, lines }), null);
});

test("a link preview's words say who it is and what it said", () => {
  assert.deepEqual(previewWords(found(momentOf(MIA))), {
    title: "Mia is in the live story",
    description: "Mia, a shy cat who loves the moon, said: “I love the moon!” Every word is chosen on chain.",
    alt: "Mia, a shy cat who loves the moon. Mia said: I love the moon!",
  });
  assert.deepEqual(previewWords(found(momentOf({ ...MIA, lines: [CAME] }))), {
    title: "Mia is in the live story",
    description: "Mia, a shy cat who loves the moon, came into the story. Every word is chosen on chain.",
    alt: "Mia, a shy cat who loves the moon, comes into the story. The narrator wrote: Mia came to play.",
  });
});

test("a long line is cut at a word in a preview, not in one", () => {
  const { description, alt } = previewWords(found(momentOf(saying("moon ".repeat(100)))));
  for (const [words, most] of [[description, 200], [alt, 400]] as const) assert.ok(words.length <= most && words.length > most - 10 && words.endsWith("moon…"), words);
});

test("the post a reader shares starts with these words, theirs to change", () => {
  assert.equal(postWords(found(momentOf(MIA))), "Meet Mia, a shy cat who loves the moon. I put Mia into a story that an AI writes live on @NeuronNetworkAI, every word chosen on chain.");
});
