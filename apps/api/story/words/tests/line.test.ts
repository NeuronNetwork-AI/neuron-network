import test from "node:test";
import assert from "node:assert/strict";
import { chatLine } from "../line.ts";
import type { LineKind } from "../line.ts";

test("a speech is the words in the first quotes, at most two sentences; the rest of the reply is let go", () => {
  const keep = (raw: string, kind: LineKind, name: string, ended: boolean) => {
    const r = chatLine(raw, kind, name, ended);
    return [r.line, raw.slice(0, r.keep)];
  };
  assert.deepEqual(keep('Ben said, "You are a great picker-up! Let us find a cozy place. I have some from last night, and', "speech", "Ben", false), ["You are a great picker-up! Let us find a cozy place.", 'Ben said, "You are a great picker-up! Let us find a cozy place.']);
  const raw = '"I think I have a special idea for a snowman," Ben exclaimed, his eyes shining. Then he ran off.';
  assert.deepEqual(keep(raw, "speech", "Ben", true), ["I think I have a special idea for a snowman.", '"I think I have a special idea for a snowman," Ben exclaimed, his eyes shining.']);
  assert.deepEqual(keep("Max: Woof! Let us play in the snow.", "speech", "Max", true), ["Woof! Let us play in the snow.", "Max: Woof! Let us play in the snow."]);
  assert.equal(chatLine("Then they packed their bags and set off.", "speech", "Ben", true).line, "");
  assert.equal(chatLine('Ben said, "I think we should', "speech", "Ben", false).line, "");
  assert.equal(chatLine('"Let us go"', "speech", "Lily", true).line, "Let us go");
});

test("narration stops where someone starts talking, and never talks about the story itself", () => {
  assert.equal(chatLine('Lily says, "Okay, Max." She runs off.', "narration", "Narrator", true).line, "");
  assert.deepEqual(chatLine('The ground cracked open. Lily looked up, "Wow!"', "narration", "Narrator", true), { line: "The ground cracked open.", keep: 24 });
  assert.equal(chatLine("The story goes to a beautiful park.", "narration", "Narrator", true).line, "");
  assert.equal(chatLine("Lily: The stars twinkled like diamonds.", "narration", "Narrator", true).line, "");
});

test("narration is the reply's first two sentences", () => {
  assert.deepEqual(chatLine("The snow sparkled like diamonds. They were drawn to the hill. Max barked.", "narration", "Narrator", true), { line: "The snow sparkled like diamonds. They were drawn to the hill.", keep: 61 });
  assert.equal(chatLine("The snow sparkled and they were drawn to", "narration", "Narrator", false).line, "");
  assert.equal(chatLine("They all went home", "narration", "Narrator", true).line, "They all went home");

});
