import test from "node:test";
import assert from "node:assert/strict";
import { found } from "../../../../tests/shared/found.ts";
import type { Guest } from "../ports.ts";
import { castVoices, restoreVoices, trimLines, guestVoices } from "../voices.ts";
import { castFile, sheet } from "./fixtures/sheets.ts";

const visitor = (wallet: string, name = "Milo"): Guest => ({ wallet, name, about: "a shy cat who loves the moon", type: "cat", trait: "shy", love: "the moon" });
const numbered = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`);
const oneFriend = () => castVoices({ characters: [sheet("lily")], narrator: castFile.narrator });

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
  const voice = { ...sheet("lily", numbered(52)), tokens: 0 };

  trimLines([voice]);

  assert.deepEqual([voice.lines.length, voice.lines[0], voice.lines[49]], [50, "line 3", "line 52"]);
});

test("on another chain a friend keeps what it said, and its count on the chain starts again", () => {
  const { all, cast } = oneFriend();
  const saved = [{ id: "lily", likes: ["apples"], lines: ["Hi"], spoken: 9, tokens: 30, spokeAt: null, chainLines: 4 }, { id: "somebody-gone", likes: [], lines: ["x"], spoken: 0, tokens: 0, spokeAt: null, chainLines: 0 }];

  restoreVoices(all, saved, { sameChain: false });

  assert.deepEqual([found(cast[0]).likes, found(cast[0]).lines, found(cast[0]).spoken, found(cast[0]).chainLines], [["apples"], ["Hi"], 9, 0]);
});

test("on the same chain a friend's count on the chain carries on", () => {
  const { all, cast } = oneFriend();

  restoreVoices(all, [{ id: "lily", likes: [], lines: [], spoken: 9, tokens: 30, spokeAt: null, chainLines: 4 }], { sameChain: true });

  assert.equal(found(cast[0]).chainLines, 4);
});

test("a reader's new display name goes with the character's next line", () => {
  const guests = guestVoices(() => true);
  guests.voiceFor({ ...visitor("w1"), by: "Ann" });

  assert.equal(guests.voiceFor({ ...visitor("w1"), by: "Anna" }).guest.by, "Anna");
});
