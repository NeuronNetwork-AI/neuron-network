"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { castVoices, restoreVoices, trimLines, guestVoices } = require("../voices.ts");

const visitor = (wallet, name = "Milo") => ({ wallet, name });
const numbered = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1}`);
const oneFriend = () => castVoices({ characters: [{ id: "lily" }], narrator: { id: "narrator" } });

test("a reader's character keeps its lines from one turn to the next", () => {
  const guests = guestVoices(() => true);
  guests.voiceFor(visitor("w1")).lines.push("Hello!");

  assert.deepEqual(guests.voiceFor(visitor("w1")).lines, ["Hello!"]);
});

test("a wallet that comes back as another character starts with no lines", () => {
  const guests = guestVoices(() => true);
  guests.voiceFor(visitor("w1", "Milo")).lines.push("Hello!");

  const next = guests.voiceFor(visitor("w1", "Pip"));

  assert.deepEqual([next.name, next.handle, next.lines], ["Pip", "pip", []]);
});

test("past 200 characters, only the ones still in the story are remembered", () => {
  const guests = guestVoices((wallet) => wallet === "w7" || wallet === "w200");
  for (let i = 0; i < 200; i++) guests.voiceFor(visitor(`w${i}`));
  assert.equal(guests.all().length, 200);

  guests.voiceFor(visitor("w200"));

  assert.deepEqual(guests.all().map((v) => v.guest.wallet), ["w7", "w200"]);
});

test("a voice remembers its last 50 lines", () => {
  const voice = { lines: numbered(52) };

  trimLines([voice]);

  assert.deepEqual([voice.lines.length, voice.lines[0], voice.lines[49]], [50, "line 3", "line 52"]);
});

test("on another chain a friend keeps what it said, and its count on the chain starts again", () => {
  const { all, cast } = oneFriend();
  const saved = [{ id: "lily", likes: ["apples"], lines: ["Hi"], spoken: 9, tokens: 30, spokeAt: null, chainLines: 4 }, { id: "somebody-gone", lines: ["x"] }];

  restoreVoices(all, saved, { sameChain: false });

  assert.deepEqual([cast[0].likes, cast[0].lines, cast[0].spoken, cast[0].chainLines], [["apples"], ["Hi"], 9, 0]);
});

test("on the same chain a friend's count on the chain carries on", () => {
  const { all, cast } = oneFriend();

  restoreVoices(all, [{ id: "lily", likes: [], lines: [], spoken: 9, tokens: 30, chainLines: 4 }], { sameChain: true });

  assert.equal(cast[0].chainLines, 4);
});

test("a reader's new display name goes with the character's next line", () => {
  const guests = guestVoices(() => true);
  guests.voiceFor({ ...visitor("w1"), by: "Ann" });

  assert.equal(guests.voiceFor({ ...visitor("w1"), by: "Anna" }).guest.by, "Anna");
});
