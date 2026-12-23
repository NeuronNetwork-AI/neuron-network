import test from "node:test";
import assert from "node:assert/strict";
import { TRAITS, TYPES } from "../character.ts";
import type { CharacterSheet } from "../character.ts";
import { Guests } from "../guests.ts";
import type { GuestInStory, GuestStatus, SavedGuests, StoryLine } from "../guests.ts";
import { ProfileError } from "../refusals.ts";

type Parts = ConstructorParameters<typeof Guests>[0];
type Status = { state: GuestStatus["state"]; ahead?: number; turns?: number; staying?: true; lines?: StoryLine[]; last?: Extract<GuestStatus, { state: "idle" }>["last"]; again?: number };

const LOVES = ["the moon", "stars"];
const sheet = (name: string, more: Partial<CharacterSheet> = {}): CharacterSheet => ({ name, trait: "shy", type: "cat", love: "the moon", ...more });
const saved = (guests: Guests): SavedGuests => JSON.parse(JSON.stringify(guests));

function make(limits: NonNullable<Parts["limits"]> = {}, clock = { t: Date.parse("2026-12-12T00:00:00Z") }) {
  const ended: Parameters<Parts["onWelcomed"]>[0][] = [];
  const left: Parameters<Parts["onLeft"]>[0][] = [];
  const said: Parameters<Parts["onSaid"]>[0][] = [];
  const guests = new Guests({ castNames: ["Lily", "Ben", "Max"], loves: LOVES, limits, now: () => clock.t, onWelcomed: (welcome) => ended.push(welcome), onLeft: (one) => left.push(one), onSaid: (line) => said.push(line) });
  return { clock, ended, left, said, guests };
}

const join = (guests: Guests, wallet: string, name: string, more?: Partial<CharacterSheet>) => guests.join(wallet, guests.characterFrom(sheet(name, more)), null);
function welcome(guests: Guests, wallet: string, name: string, chapter = 1, n = 1) {
  join(guests, wallet, name);
  for (const [i, who] of [null, name, "Ben"].entries()) {
    guests.turn(chapter);
    guests.wrote({ n: n + i, who, line: `${name}'s welcome, line ${i}.` });
  }
}
const names = (entries: GuestInStory[]) => entries.map((e) => e.guest.name);
const listed = (guests: Guests) => guests.listing().map(({ name }) => name);
const statusOf = (guests: Guests, wallet: string): Status => guests.status(wallet);
const restore = (guests: Guests, written: unknown) => guests.restore(written as SavedGuests);
const code = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof ProfileError);
    return e.code;
  }
  return null;
};

test("the page builds its form from what a character may be", () => {
  assert.deepEqual(make().guests.options, { nameMin: 2, nameMax: 12, traits: TRAITS, types: TYPES, loves: LOVES, againSecs: 600 });
});

test("a welcome is three turns: it comes in, it speaks, a friend welcomes it; then it stays", () => {
  const { guests, ended } = make();
  join(guests, "walletA", "Mia");
  join(guests, "walletB", "Tom", { type: "robot" });
  assert.equal(guests.waiting, 2);
  assert.deepEqual([statusOf(guests, "walletA").state, statusOf(guests, "walletA").ahead, statusOf(guests, "walletB").ahead], ["waiting", 0, 1]);
  assert.deepEqual([statusOf(guests, "walletA").turns, statusOf(guests, "walletB").turns], [0, 3]);

  let v = guests.turn(4);
  assert.deepEqual([v?.guest.name, v?.guest.wallet, v?.step, v?.again], ["Mia", "walletA", "arrives", false]);
  assert.deepEqual(guests.turn(4)?.step, "arrives");
  assert.equal(statusOf(guests, "walletA").state, "now");
  assert.deepEqual([statusOf(guests, "walletB").ahead, statusOf(guests, "walletB").turns], [1, 3]);
  guests.wrote({ n: 10, line: "A shy cat named Mia came to the park." });

  v = guests.turn(4);
  assert.deepEqual([v?.step, v?.again], ["speaks", false]);
  assert.equal(statusOf(guests, "walletB").turns, 2);
  guests.wrote({ n: 11, who: "Mia", line: "Hello! I love the moon." });

  v = guests.turn(4);
  assert.equal(v?.step, "answered");
  assert.equal(ended.length, 0);
  guests.wrote({ n: 12, who: "Ben", line: "Me too!" });

  const lines = [{ n: 10, who: null, line: "A shy cat named Mia came to the park." }, { n: 11, who: "Mia", line: "Hello! I love the moon." }, { n: 12, who: "Ben", line: "Me too!" }];
  const here = statusOf(guests, "walletA");
  assert.deepEqual([here.state, here.staying, guests.saidOf("walletA"), here.lines], ["now", true, 1, lines]);
  assert.equal(guests.staying("walletA")?.guest.name, "Mia");
  assert.deepEqual(ended.map((e) => [e.wallet, e.name, e.lines.length]), [["walletA", "Mia", 3]]);
  assert.deepEqual([guests.turn(4)?.guest.name, statusOf(guests, "walletB").state, guests.waiting], ["Tom", "now", 0]);
  assert.deepEqual(statusOf(guests, "walletC"), { state: "idle", last: null, again: 0 });
});

test("a wallet has one character in the story, and a new one takes its place", () => {
  const { guests, left } = make();
  join(guests, "walletA", "Mia");
  assert.equal(code(() => join(guests, "walletA", "Tom")), "busy");
  guests.turn(1);
  assert.equal(code(() => guests.checkJoin("walletA", sheet("Tom"))), "busy");
  guests.wrote({ n: 1, line: "Mia came along." });
  guests.turn(1);
  guests.wrote({ n: 2, who: "Mia", line: "Hi!" });
  guests.turn(1);
  guests.wrote({ n: 3, who: "Lily", line: "Welcome!" });
  assert.equal(code(() => join(guests, "walletA", "Mia")), "in");
  assert.equal(code(() => join(guests, "walletB", "Mia", { type: "dog" })), "taken");
  join(guests, "walletA", "Tom");
  assert.deepEqual(left.map((l) => [l.wallet, l.name, l.why]), [["walletA", "Mia", "changed"]]);
  assert.deepEqual([guests.staying("walletA"), statusOf(guests, "walletA").state, guests.counts], [null, "waiting", { waiting: 1, staying: 0, sent: 2 }]);
  join(guests, "walletB", "Mia", { type: "dog" });
  assert.equal(statusOf(guests, "walletB").state, "waiting");
});

test("a turn that comes up empty is tried once more, and the story moves on", () => {
  const { guests } = make();
  join(guests, "walletA", "Mia");
  guests.turn(1);
  guests.passed();
  assert.equal(guests.turn(1)?.step, "arrives");
  guests.passed();
  assert.equal(guests.turn(1)?.step, "speaks");
  guests.passed();
  assert.equal(guests.turn(1)?.step, "speaks");
  guests.passed();
  assert.equal(guests.turn(1), null);
  const s = statusOf(guests, "walletA");
  assert.deepEqual([s.state, s.staying, s.lines], ["now", true, []]);
});

test("a new chapter during a visit says who the character is again", () => {
  const { guests } = make();
  join(guests, "walletA", "Mia");
  guests.turn(7);
  guests.wrote({ n: 1, line: "Mia came along." });
  assert.equal(guests.turn(8)?.again, true);
});

test("while many wait, a visit is two turns, and the line has an end", () => {
  const { guests } = make({ busyAt: 2, waitingMax: 3 });
  ["Ann", "Bob", "Cat"].forEach((n, i) => join(guests, `wallet${i}`, n));
  assert.equal(statusOf(guests, "wallet2").turns, 4);
  assert.equal(code(() => join(guests, "wallet3", "Dan")), "full");
  guests.turn(1);
  guests.wrote({ n: 1, line: "Ann came." });
  guests.turn(1);
  guests.wrote({ n: 2, who: "Ann", line: "Hi!" });
  assert.deepEqual([statusOf(guests, "wallet0").state, statusOf(guests, "wallet0").staying], ["now", true]);
  assert.deepEqual([guests.turn(1)?.guest.name, guests.turn(1)?.step], ["Bob", "arrives"]);
});

test("the characters in the story take turns, a few to a chapter", () => {
  const { guests } = make({ room: 2 });
  assert.deepEqual(guests.playing(1), []);
  welcome(guests, "wA", "Ann", 1, 1);
  welcome(guests, "wB", "Bob", 1, 4);
  welcome(guests, "wC", "Cat", 1, 7);
  assert.deepEqual(names(guests.playing(1)), ["Ann", "Bob", "Cat"]);
  const seen = [];
  for (let c = 2; c <= 7; c++) seen.push(names(guests.playing(c)).join());
  assert.deepEqual(seen, ["Ann,Bob", "Cat,Ann", "Bob,Cat", "Ann,Bob", "Cat,Ann", "Bob,Cat"]);
  assert.deepEqual(names(guests.playing(7)), ["Bob", "Cat"]);
  welcome(guests, "wD", "Dan", 7, 10);
  assert.deepEqual(names(guests.playing(7)), ["Bob", "Cat", "Dan"]);
  assert.ok(names(guests.playing(8)).includes("Dan"));
});

test("a line said by or to a character in the story is kept for its reader", () => {
  const { guests, said } = make({ linesKept: 3 });
  welcome(guests, "wA", "Ann");
  guests.noteLine("wA", { n: 20, who: "Ann", line: "I love the moon!" });
  guests.noteLine("wA", { n: 21, who: "Ben", line: "Me too, Ann." });
  guests.noteLine("wB", { n: 22, who: "Max", line: "Nobody here." });
  const s = statusOf(guests, "wA");
  assert.deepEqual([guests.saidOf("wA"), s.lines?.map((l) => l.n)], [2, [3, 20, 21]]);
  assert.deepEqual(said, [{ wallet: "wA", name: "Ann", n: 20, line: "I love the moon!" }]);
});

test("the pages are told who is in the story, who plays in this chapter and who is coming in", () => {
  const { guests } = make({ room: 1 });
  welcome(guests, "wA", "Ann", 1, 1);
  welcome(guests, "wB", "Bob", 1, 4);
  guests.playing(2);
  join(guests, "wC", "Cat");
  guests.turn(2);
  guests.wrote({ n: 7, line: "Cat came to play." });
  guests.turn(2);
  guests.wrote({ n: 8, who: "Cat", line: "Hi!" });
  assert.deepEqual(guests.listing().map((r) => [r.name, r.wallet, r.lines, r.playing, Boolean(r.arriving)]), [
    ["Ann", "wA", 1, true, false],
    ["Bob", "wB", 1, false, false],
    ["Cat", "wC", 1, true, true],
  ]);
  assert.deepEqual(guests.listing()[0]?.about, "a shy cat who loves the moon");
  guests.noteLine("wA", { n: 9, who: "Ann", line: "Welcome, Cat!" });
  assert.deepEqual([guests.saidOf("wA"), guests.saidOf("wB"), guests.saidOf("wC"), guests.saidOf("nobody")], [2, 1, 1, 0]);
});

test("the story holds so many characters; past that the one there longest leaves", () => {
  const { guests, left, clock } = make({ stayMax: 2 });
  welcome(guests, "wA", "Ann", 1, 1);
  welcome(guests, "wB", "Bob", 1, 4);
  welcome(guests, "wC", "Cat", 1, 7);
  assert.deepEqual(listed(guests), ["Bob", "Cat"]);
  assert.deepEqual(left.map((l) => [l.name, l.why]), [["Ann", "full"]]);
  const s = statusOf(guests, "wA");
  assert.deepEqual([s.state, s.last?.name, s.again], ["idle", "Ann", 600]);
  assert.equal(code(() => guests.checkJoin("wA", sheet("Ann"))), "wait");
  clock.t += 10 * 60_000;
  join(guests, "wA", "Ann");
  assert.equal(statusOf(guests, "wA").state, "waiting");
});

test("the line and a welcome under way come back after a restart", () => {
  const { guests } = make();
  join(guests, "walletA", "Mia");
  join(guests, "walletB", "Tom");
  guests.turn(1);
  guests.wrote({ n: 1, line: "Mia came along." });
  const again = make().guests;
  again.restore(saved(guests));
  assert.deepEqual([again.waiting, statusOf(again, "walletA").state, statusOf(again, "walletA").ahead, statusOf(again, "walletB").ahead], [2, "waiting", 0, 1]);
  assert.deepEqual([again.turn(2)?.guest.name, again.turn(2)?.step], ["Mia", "arrives"]);
  assert.equal(again.counts.sent, 2);
  const { guests: full } = make({ room: 1 });
  welcome(full, "wA", "Ann", 3);
  welcome(full, "wB", "Bob", 3);
  full.playing(4);
  const back = make({ room: 1 }).guests;
  back.restore(saved(full));
  assert.deepEqual([listed(back), names(back.playing(4)), statusOf(back, "wB").staying], [["Ann", "Bob"], names(full.playing(4)), true]);
});

test("characters welcomed before characters stayed can be brought back, once each", () => {
  const { guests } = make();
  const ann = { ...sheet("Ann"), about: "a shy cat who loves the moon" };
  restore(guests, { pending: [], visit: null, done: [{ wallet: "wA", name: "Ann", lines: [], ended: "2026-12-16T02:28:54.075Z" }], sent: 1 });
  assert.equal(guests.bringBack({ wallet: "wA", character: ann, by: "Zed", since: "2026-12-16T02:28:54.075Z" }), true);
  assert.equal(guests.bringBack({ wallet: "wA", character: ann, by: "Zed", since: "2026-12-16T02:28:54.075Z" }), false);
  assert.deepEqual([names(guests.playing(9)), statusOf(guests, "wA").staying, guests.listing()[0]?.by], [["Ann"], true, "Zed"]);
});

test("what is missing from a saved state, or damaged in it, is left out and the rest comes back", () => {
  const { guests } = make();
  restore(guests, { pending: null, visit: null, present: [null, { guest: null }, { guest: { wallet: "wA", ...sheet("Ann") }, since: "2026-12-16T02:28:54.075Z" }], round: { chapter: 1 }, done: [null, {}], sent: null });
  assert.deepEqual([listed(guests), guests.counts], [["Ann"], { waiting: 0, staying: 1, sent: 0 }]);
  guests.restore({ done: null, present: null });
  assert.deepEqual(listed(guests), []);
});

test("a reader is told how long until their character can come back", () => {
  const { guests, clock } = make({ stayMax: 1 });
  welcome(guests, "wA", "Ann", 1, 1);
  welcome(guests, "wB", "Bob", 2, 4);
  const told = () => {
    try {
      join(guests, "wA", "Ann");
    } catch (e) {
      assert.ok(e instanceof ProfileError);
      return [e.message, e.retryIn];
    }
    return null;
  };
  assert.deepEqual(told(), ["Your character can come back in 10 minutes.", 600]);
  clock.t += 539_000;
  assert.deepEqual(told(), ["Your character can come back in 2 minutes.", 61]);
  clock.t += 1000;
  assert.deepEqual(told(), ["Your character can come back in a minute.", 60]);
});

test("a line saved before characters belonged to wallets is let go", () => {
  const { guests } = make();
  restore(guests, { pending: [{ id: "abc", name: "Zed" }], visit: { guest: { id: "def", name: "Kit" } } });
  assert.equal(guests.waiting, 0);
});

test("a changed display name goes with the character, and a changed character leaves the story", () => {
  const { guests, left } = make();
  welcome(guests, "wA", "Ann");
  guests.profileChanged("wA", sheet("Ann"), "Zed");
  assert.deepEqual([guests.listing()[0]?.by, left], ["Zed", []]);
  guests.profileChanged("wA", sheet("Tom"), "Zed");
  assert.deepEqual([listed(guests), left.map(({ name, why }) => [name, why]), statusOf(guests, "wA").again], [[], [["Ann", "changed"]], 0]);
});
