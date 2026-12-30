import test from "node:test";
import assert from "node:assert/strict";
import { loadCast } from "../../story/index.ts";
import { characterFrom, TRAITS, TYPES } from "../character.ts";
import { ProfileError } from "../refusals.ts";

const { topics } = loadCast();
const RULES = { castNames: ["Lily", "Ben", "Max", "Narrator"], loves: Object.keys(topics) };
const MIA = { name: "mia", trait: "shy", type: "cat", love: "the moon" };
const named = (name: unknown) => characterFrom({ ...MIA, name }, RULES).name;
const refused = (code: string, message?: string) => (error: unknown) => {
  assert.ok(error instanceof ProfileError);
  assert.equal(error.code, code);
  if (message) assert.equal(error.message, message);
  return true;
};

test("a name is letters only, and is written the way a name is", () => {
  assert.deepEqual(["mia", "  ZOE ", "Cassie", "Bo", "Abcdefghijkl"].map(named), ["Mia", "Zoe", "Cassie", "Bo", "Abcdefghijkl"]);
  for (const wrongLength of ["", "M", "Abcdefghijklm", 7, null, undefined]) assert.throws(() => named(wrongLength), refused("name", "Give your character a name of 2 to 12 letters."), String(wrongLength));
  for (const notLetters of ["Mia Rose", "Mia2", "Mia!", "Zoë", "<b>"]) assert.throws(() => named(notLetters), refused("name", "A name is letters only, with no spaces."), notLetters);
});

test("a name the story won't take is turned down, since it goes to the model and onto the chain for good", () => {
  for (const bad of ["Reader", "System", "You", "Hitler", "Shithead", "Bitchy", "Fuk", "Solana", "Trump", "Kill", "Nazis"]) assert.throws(() => named(bad), refused("blocked", "That name can't go into the story. Try another one."), bad);
});

test("the cast's names are theirs, whatever the capitals", () => {
  for (const [typed, shown] of [["lily", "Lily"], ["MAX", "Max"], ["Narrator", "Narrator"]]) assert.throws(() => named(typed), refused("taken", `${shown} is already in the story. Pick another name.`));
});

test("the rest of a character comes from the lists", () => {
  assert.deepEqual(characterFrom(MIA, RULES), { name: "Mia", trait: "shy", type: "cat", love: "the moon", about: "a shy cat who loves the moon" });
  for (const wrong of [{ trait: "evil" }, { type: "wizard" }, { love: "money" }, { love: undefined }]) assert.throws(() => characterFrom({ ...MIA, ...wrong }, RULES), refused("sheet", "Pick one from each list."));
  assert.throws(() => characterFrom({}, RULES), refused("name"));
});

test("every pick reads as a sentence that starts with 'a'", () => {
  for (const word of [...TRAITS, ...TYPES]) assert.match(word, /^[^aeiou]/);
});
