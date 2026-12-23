"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { isEcho } = require("../echo.ts");

test("four words said again are an echo", () => {
  assert.equal(isEcho("Let's fly the kite!", ["Let's fly the kite!"]), true);
});

test("a line that shares seven of its nine words with a recent one is new", () => {
  assert.equal(isEcho("We saw red kites fly over hills today again.", ["Today red kites fly over hills we jumped."]), false);
});

test("five words found in a longer line are not a copy", () => {
  assert.equal(isEcho("The kite is so high.", ["Look at that, the kite is so high above the big green hill today."]), false);
});

test("a copied sentence is an echo whatever is said before and after it", () => {
  const before = "Well, I was thinking we should try building the biggest kite we have ever made.";
  const line = "Look over there! I was thinking we should try building the biggest kite we have ever made. Maybe we can use the old string machines from the barn.";
  assert.equal(isEcho(line, [before]), true);
});
