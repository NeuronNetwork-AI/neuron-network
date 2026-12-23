import test from "node:test";
import assert from "node:assert/strict";
import { displayNameFrom } from "../display-name.ts";
import { ProfileError } from "../refusals.ts";

const refused = (code: string) => (error: unknown) => error instanceof ProfileError && error.code === code;

test("a display name is 2 to 20 letters and numbers, with single separators between them", () => {
  for (const [typed, shown] of [["  Zed   the 2nd ", "Zed the 2nd"], ["moon_cat-7", "moon_cat-7"], ["Zo", "Zo"], ["a".repeat(20), "a".repeat(20)]]) assert.equal(displayNameFrom(typed), shown);
  for (const bad of ["Z", "a".repeat(21), "Zed!", "Zed  -x", "-Zed", "Zed.", "zed@home", "Zoë", "x.com", 7]) assert.throws(() => displayNameFrom(bad), refused("display"), String(bad));
});

test("no display name is an answer too", () => {
  for (const none of [undefined, null, "", "   "]) assert.equal(displayNameFrom(none), null);
});

test("a display name can't pass for ours or hold a blocked word, however it is spelled", () => {
  for (const bad of ["Neuron Team", "neur0n", "Official Zed", "Admin", "The Narrator", "Shit Head", "sh1thead", "Sol Ana", "token guy", "H1tler"]) assert.throws(() => displayNameFrom(bad), refused("blocked"), bad);
});

test("a word that can't be shown is not let in with its letters spread out", () => {
  for (const spread of ["f_uck", "as shole"]) assert.throws(() => displayNameFrom(spread), { code: "blocked" }, spread);
});
