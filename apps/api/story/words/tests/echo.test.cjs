"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { isEcho } = require("../echo.ts");

test("echoes are caught; short replies may repeat", () => {
  assert.ok(isEcho("I like smart and I can talk about stars!", ["I like smart and I can talk about stars too!"]));
  assert.ok(!isEcho("Yes, let's!", ["Yes, let's!"]));
  assert.ok(!isEcho("Let's build a castle!", ["Let's build a tower!"]));
  assert.ok(!isEcho("We can fly the kite at the beach today.", ["Max ran to the park with his ball."]));
});

test("a line copied out of a longer one is an echo too", () => {
  assert.ok(isEcho("Okay, okay, Max, I'll take you to the galaxy and play with Ben.", ['Lily says, "Okay, okay, Max, I\'ll take you to the galaxy and play with Ben." She and Max head to the spaceship.']));
  assert.ok(!isEcho("Let's go to the galaxy, Max!", ["Okay, Max, I'll take you to the galaxy and play with Ben."]));
  assert.ok(isEcho("Hey buddy, I was thinking we should try building the biggest kite we've ever made. Maybe we can use the old string machines.", ["Hey buddy! I was thinking we should try building the biggest kite we've ever made."]));
});

test("a line that opens like a recent one, or shares most of its words, is an echo", () => {
  const before = "They continue playing outside, and Ben builds a big tree fort, while Lily tries to find her way home again, but she gets lost.";
  assert.ok(isEcho("They continue playing outside, and Max runs over, barking at Lily to come back.", [before]));
  assert.ok(isEcho("Ben builds another big tree fort while they continue playing outside, and Lily tries her best not get lost again.", [before]));
  assert.ok(!isEcho("Hey, buddy! I just saw this pretty shiny thing in the air.", ["Hey, buddy, I bet this new bit is a spaceship!"]));
});
