"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { loadCast } = require("../cast.ts");
const { storyPersona, storyIntro, chapterOpening, chatSystem, chapterAsk, turnAsk, readerAsk, guestArrives, guestSays, guestAnswered, guestTalks } = require("./prompts.ts");

const cf = loadCast();
const sheet = (id, lines = [], likes = []) => ({ ...cf.characters.find((c) => c.id === id), lines, likes });
const cast = (lily, ben, max) => [sheet("lily", ...lily), sheet("ben", ...ben), sheet("max", ...max)];

test("sheets render as story sentences", () => {
  const lily = sheet("lily", [], ["kites", "the sea"]);
  assert.equal(storyPersona(lily), "Lily was a curious girl who loved the stars. She also liked kites and the sea.");
  assert.equal(storyPersona(sheet("ben")), "Ben was a brave boy who liked to build things.");
  assert.match(storyIntro(cast([[]], [[]], [[]])), /^Once upon a time, there were three friends: Lily, Ben and Max\. Lily was/);
});

test("chapter openings start at chapter 2 and visit every one before repeating", () => {
  assert.equal(chapterOpening(cf.openings, 1, 5), null);
  const n = cf.openings.length;
  const seen = new Set(Array.from({ length: n }, (_, i) => chapterOpening(cf.openings, i + 2, 5)));
  assert.equal(seen.size, n);
  assert.equal(chapterOpening(cf.openings, 2, 5), chapterOpening(cf.openings, 2 + n, 5));
});

test("a chat model gets the cast in its system message, likes at each chapter, a question each turn", () => {
  const c = cast([[], ["snowmen"]], [[], ["snowmen"]], [[], []]);
  c[1].likes = ["snowmen"];
  c[0].likes = [];
  assert.equal(chatSystem(c), "You write a children's story about three friends: Lily, a curious girl who loves the stars; Ben, a brave boy who likes to build things; and Max, a funny dog who loves to play. Each answer is one or two short sentences that move the story along. Something new happens in every answer.");
  assert.equal(chapterAsk(c, "One snowy morning,"), "The story begins: One snowy morning, the three friends went out to play. (Ben keeps talking about snowmen.) What happens first?");
  c[0].likes = ["kites", "the moon"];
  assert.equal(chapterAsk(c, null), "The story begins: Once upon a time, the three friends went out to play. (Lily keeps talking about kites and the moon, and Ben about snowmen.) What happens first?");
  assert.equal(turnAsk("speech", c[1], c[0]), "What does Ben say to Lily?");
  assert.equal(turnAsk("narration", c[1], c[0]), "What happens next?");
  assert.equal(turnAsk("narration", c[1], c[0], cf.narration, 1), cf.narration[1]);
});

test("a chapter's first question can carry where the story stopped, and then asks what happens next", () => {
  const c = cast([[], ["snowmen"]], [[], ["snowmen"]], [[], []]);
  c[0].likes = ["kites", "the moon"];
  c[1].likes = ["snowmen"];
  const stopped = "Max found a red ball under the old tree. Lily laughed and threw it far.";
  assert.equal(
    chapterAsk(c, "One snowy morning,", stopped),
    "The story so far: Max found a red ball under the old tree. Lily laughed and threw it far. The story goes on: One snowy morning, the three friends went out to play again. (Lily keeps talking about kites and the moon, and Ben about snowmen.) What happens next?"
  );
  c[0].likes = [];
  c[1].likes = [];
  assert.equal(chapterAsk(c, null, stopped), `The story so far: ${stopped} The story goes on: Later, the three friends went out to play again. What happens next?`);
  for (const none of [null, undefined, ""]) assert.equal(chapterAsk(c, "One snowy morning,", none), "The story begins: One snowy morning, the three friends went out to play. What happens first?");
});

test("a reader's question becomes the turn's prompt, to a character or to the narrator", () => {
  assert.strictEqual(readerAsk("speech", { name: "Lily" }, "What is your favourite star?"), 'A reader of the story asks Lily: "What is your favourite star?" What does Lily say?');
  assert.strictEqual(readerAsk("narration", { name: "Narrator" }, "Then it starts to snow"), 'A reader of the story says: "Then it starts to snow." What happens next? Describe what they do, not what they say.');
});

test("the questions the model is asked name the character and what it is", () => {
  const g = { name: "Mia", type: "cat", love: "the moon", about: "a shy cat who loves the moon" };
  assert.equal(guestArrives(g), "A new friend comes to play: Mia, a shy cat who loves the moon. What does Mia the cat do? Describe what they do, not what they say.");
  assert.equal(guestSays(g, { name: "Lily" }), "Mia says hello to Lily. What does Mia say about the moon?");
  assert.equal(guestSays(g, { name: "Ben" }, true), "Mia, a shy cat who loves the moon, is playing with the friends. Mia says hello to Ben. What does Mia say about the moon?");
  assert.equal(guestAnswered({ name: "Ben" }, g), "What does Ben say to welcome Mia?");
});

test("the questions for a character in the story say who it is", () => {
  const g = { name: "Mia", trait: "shy", type: "cat", love: "the moon", about: "a shy cat who loves the moon" };
  assert.equal(guestTalks(g, { name: "Ben" }), "What does Mia the cat say to Ben?");
  const cast = [{ name: "Lily", likes: ["kites"] }, { name: "Ben", likes: [] }, { name: "Max", likes: [] }];
  assert.equal(chapterAsk(cast, "One sunny day,", null, [g]), "The story begins: One sunny day, the three friends went out to play with Mia the shy cat. (Lily keeps talking about kites, and Mia about the moon.) What happens first?");
  const leo = { name: "Leo", trait: "happy", type: "girl", love: "towers" };
  assert.equal(chapterAsk([{ name: "Lily", likes: [] }, { name: "Ben", likes: [] }], "Later,", "They waved.", [g, leo]), "The story so far: They waved. The story goes on: Later, the two friends went out to play again with Mia the shy cat and Leo the happy girl. (Mia keeps talking about the moon, and Leo about towers.) What happens next?");
  assert.equal(chapterAsk(cast, "One sunny day,"), "The story begins: One sunny day, the three friends went out to play. (Lily keeps talking about kites.) What happens first?");
});
