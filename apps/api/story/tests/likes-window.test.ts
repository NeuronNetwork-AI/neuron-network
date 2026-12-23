import test from "node:test";
import assert from "node:assert/strict";
import { updateLikes } from "../likes.ts";

const TOPICS = new Map([["kite", "kites"], ["boat", "boats"], ["car", "cars"]]);
const nothing = (count: number) => Array<string>(count).fill("Let's play tag.");
const talker = (id: string, lines: string[], likes: string[] = []) => ({ id, lines, likes });
function likesOf(...cast: ReturnType<typeof talker>[]) {
  updateLikes(cast, TOPICS);
  return cast.map(({ likes }) => likes);
}

test("a topic becomes a like when it comes up twice in a character's last twelve lines", () => {
  assert.deepEqual(likesOf(talker("ben", ["My kite!", ...nothing(10), "A kite!"])), [["kites"]]);
  assert.deepEqual(likesOf(talker("ben", ["My kite!", ...nothing(11), "A kite!"])), [[]]);
});

test("a like lasts as long as it came up in the last twenty-four lines", () => {
  assert.deepEqual(likesOf(talker("ben", ["My boat!", ...nothing(23)], ["boats"])), [["boats"]]);
  assert.deepEqual(likesOf(talker("ben", ["My boat!", ...nothing(24)], ["boats"])), [[]]);
});

test("on a tie whoever has the like keeps it, and nobody gains a new one", () => {
  assert.deepEqual(likesOf(talker("ben", ["My boat!"], ["boats"]), talker("max", ["A boat!"])), [["boats"], []]);
  assert.deepEqual(likesOf(talker("ben", ["My boat!", "Boat!"]), talker("max", ["A boat!", "That boat."])), [[], []]);
});

test("topics that come up equally often are taken in the order of the alphabet", () => {
  assert.deepEqual(likesOf(talker("ben", ["A kite, a car, a boat.", "Kite, car and boat!"])), [["boats", "cars"]]);
});
