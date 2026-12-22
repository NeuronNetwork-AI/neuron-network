// Readers' characters (guests.cjs): what a name may be, the line, the turns of a welcome, and
// staying in the story after it.
// Run with `npm run terminal:test`.
const test = require("node:test");
const assert = require("node:assert");
const { Guests, GuestError, cleanName, aboutOf, TRAITS, TYPES } = require("./guests.cjs");
const { loadCast, guestArrives, guestSays, guestAnswered, guestTalks, chapterAsk } = require("../../../llm/characters.cjs");

const CAST = [{ id: "lily", name: "Lily" }, { id: "ben", name: "Ben" }, { id: "max", name: "Max" }, { id: "narrator", name: "Narrator" }];
const LOVES = Object.keys(loadCast().topics);
const sheet = (name, more = {}) => ({ name, trait: "shy", type: "cat", love: "the moon", ...more });
const make = (limits = {}, clock = { t: Date.parse("2026-12-12T00:00:00Z") }) => {
  const ended = [];
  const left = [];
  const said = [];
  const guests = new Guests({ cast: CAST, loves: LOVES, limits, now: () => clock.t, onEnd: (v) => ended.push(v), onLeave: (l) => left.push(l), onLine: (l) => said.push(l) });
  return { clock, ended, left, said, guests };
};
/** `wallet`'s character, made from `name`, joins the line. */
const join = (guests, wallet, name, more) => guests.join(wallet, guests.character(sheet(name, more)));
/** `wallet`'s character joins the line and is welcomed in `chapter`: it comes in, speaks, and
 *  a friend welcomes it. */
const welcome = (guests, wallet, name, chapter = 1, n = 1) => {
  join(guests, wallet, name);
  guests.turn(chapter);
  guests.wrote({ n, line: `${name} came to play.` });
  guests.turn(chapter);
  guests.wrote({ n: n + 1, who: name, line: "Hi!" });
  guests.turn(chapter);
  guests.wrote({ n: n + 2, who: "Ben", line: "Welcome!" });
};
const names = (entries) => entries.map((e) => e.guest.name);
const code = (fn) => {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof GuestError, String(e));
    return e.code;
  }
  return null;
};

test("a name is letters only, and is written the way a name is", () => {
  assert.equal(cleanName("mia"), "Mia");
  assert.equal(cleanName("  ZOE "), "Zoe");
  assert.equal(cleanName("Cassie"), "Cassie");
  for (const bad of ["", "M", "Mia Rose", "Mia2", "Mia!", "Thisnameistoolong", "Zoë", "<b>", 7, null]) assert.equal(code(() => cleanName(bad)), "name", String(bad));
});

test("a name the story won't take is turned down", () => {
  for (const bad of ["Narrator", "Reader", "System", "You", "Hitler", "Shithead", "Bitchy", "Fuk", "Solana", "Trump", "Kill", "Nazis"]) assert.equal(code(() => cleanName(bad)), "blocked", bad);
  // The cast's names are theirs.
  const { guests } = make();
  assert.equal(code(() => guests.character(sheet("lily"))), "taken");
  assert.equal(code(() => guests.character(sheet("MAX"))), "taken");
});

test("the rest of a character comes from the lists", () => {
  const { guests } = make();
  assert.deepEqual(guests.character(sheet("mia")), { name: "Mia", trait: "shy", type: "cat", love: "the moon", about: "a shy cat who loves the moon" });
  assert.equal(aboutOf({ trait: "bold", type: "dragon", love: "rockets" }), "a bold dragon who loves rockets");
  for (const bad of [{ trait: "evil" }, { type: "wizard" }, { love: "money" }, { love: undefined }]) assert.equal(code(() => guests.character(sheet("Tom", bad))), "sheet");
  assert.equal(code(() => guests.character()), "name");
  const o = guests.options();
  assert.deepEqual([o.traits, o.types, o.loves.length, o.nameMax, o.againSecs], [TRAITS, TYPES, LOVES.length, 12, 600]);
  // Every pick reads as a sentence: "a <trait> <type>".
  for (const t of TRAITS) assert.match(t, /^[^aeiou]/);
});

test("the questions the model is asked name the character and what it is", () => {
  const g = { name: "Mia", type: "cat", love: "the moon", about: "a shy cat who loves the moon" };
  assert.equal(guestArrives(g), "A new friend comes to play: Mia, a shy cat who loves the moon. What does Mia the cat do? Describe what they do, not what they say.");
  assert.equal(guestSays(g, { name: "Lily" }), "Mia says hello to Lily. What does Mia say about the moon?");
  assert.equal(guestSays(g, { name: "Ben" }, true), "Mia, a shy cat who loves the moon, is playing with the friends. Mia says hello to Ben. What does Mia say about the moon?");
  assert.equal(guestAnswered({ name: "Ben" }, g), "What does Ben say to welcome Mia?");
});

test("a welcome is three turns: it comes in, it speaks, a friend welcomes it; then it stays", () => {
  const { guests, ended } = make();
  const mia = join(guests, "walletA", "Mia");
  join(guests, "walletB", "Tom", { type: "robot" });
  assert.deepEqual([mia.wallet, mia.name, mia.about, mia.by], ["walletA", "Mia", "a shy cat who loves the moon", null]);
  assert.equal(guests.waiting, 2);
  assert.deepEqual([guests.status("walletA").state, guests.status("walletA").ahead, guests.status("walletB").ahead], ["waiting", 0, 1]);
  assert.deepEqual([guests.turnsAhead("walletA"), guests.turnsAhead("walletB")], [0, 3]);

  let v = guests.turn(4);
  assert.deepEqual([v.guest.name, v.guest.wallet, v.step, v.again], ["Mia", "walletA", "arrives", false]);
  // Asked again before the turn ends (it failed and is written again): the same step.
  assert.deepEqual(guests.turn(4).step, "arrives");
  assert.equal(guests.status("walletA").state, "now");
  assert.deepEqual([guests.status("walletB").ahead, guests.turnsAhead("walletB")], [1, 3]);
  guests.wrote({ n: 10, line: "A shy cat named Mia came to the park." });

  v = guests.turn(4);
  assert.deepEqual([v.step, v.again], ["speaks", false]);
  assert.equal(guests.turnsAhead("walletB"), 2);
  guests.wrote({ n: 11, who: "Mia", line: "Hello! I love the moon." });

  v = guests.turn(4);
  assert.equal(v.step, "answered");
  assert.equal(ended.length, 0);
  guests.wrote({ n: 12, who: "Ben", line: "Me too!" });

  const lines = [{ n: 10, who: null, line: "A shy cat named Mia came to the park." }, { n: 11, who: "Mia", line: "Hello! I love the moon." }, { n: 12, who: "Ben", line: "Me too!" }];
  // Mia stays in the story, and plays in the rest of the chapter.
  const here = guests.status("walletA");
  assert.deepEqual([here.state, here.staying, here.said, here.lines], ["now", true, 1, lines]);
  assert.equal(guests.staying("walletA").guest.name, "Mia");
  // Whoever keeps the profiles is told the welcome is over.
  assert.deepEqual(ended.map((e) => [e.wallet, e.name, e.lines.length]), [["walletA", "Mia", 3]]);
  // The next in line comes in.
  assert.deepEqual([guests.turn(4).guest.name, guests.status("walletB").state, guests.waiting], ["Tom", "now", 0]);
  // A wallet that never sent a character.
  assert.deepEqual(guests.status("walletC"), { state: "idle", last: null, again: 0 });
});

test("a wallet has one character in the story, and a new one takes its place", () => {
  const { guests, left } = make();
  join(guests, "walletA", "Mia");
  assert.equal(code(() => join(guests, "walletA", "Tom")), "busy");
  guests.turn(1);
  assert.equal(code(() => guests.checkJoin("walletA")), "busy");
  guests.wrote({ n: 1, line: "Mia came along." });
  guests.turn(1);
  guests.wrote({ n: 2, who: "Mia", line: "Hi!" });
  guests.turn(1);
  guests.wrote({ n: 3, who: "Lily", line: "Welcome!" });
  // In the story, Mia can't be sent in again.
  assert.equal(code(() => guests.checkJoin("walletA")), "in");
  assert.equal(code(() => join(guests, "walletA", "Mia")), "in");
  // Nor can another reader's Mia while it's there.
  assert.equal(code(() => join(guests, "walletB", "Mia", { type: "dog" })), "taken");
  // Another character of the same wallet goes in its place, at once.
  assert.equal(join(guests, "walletA", "Tom").name, "Tom");
  assert.deepEqual(left.map((l) => [l.wallet, l.name, l.why]), [["walletA", "Mia", "changed"]]);
  assert.deepEqual([guests.staying("walletA"), guests.status("walletA").state, guests.sent], [null, "waiting", 2]);
  // Mia's name is free again.
  assert.equal(join(guests, "walletB", "Mia", { type: "dog" }).name, "Mia");
  // And a reader who took their character out can send one in again straight away.
  assert.equal(guests.leave("walletC", "changed"), null);
});

test("a turn that comes up empty is tried once more, and the story moves on", () => {
  const { guests } = make();
  join(guests, "walletA", "Mia");
  guests.turn(1);
  guests.passed();
  assert.equal(guests.turn(1).step, "arrives");
  guests.passed(); // the narrator had nothing twice: the character still gets its line
  assert.equal(guests.turn(1).step, "speaks");
  guests.passed();
  assert.equal(guests.turn(1).step, "speaks");
  guests.passed();
  // No line of its own, so nothing for a friend to answer. It stays all the same.
  assert.equal(guests.turn(1), null);
  const s = guests.status("walletA");
  assert.deepEqual([s.state, s.staying, s.lines], ["now", true, []]);
});

test("a new chapter during a visit says who the character is again", () => {
  const { guests } = make();
  join(guests, "walletA", "Mia");
  guests.turn(7);
  guests.wrote({ n: 1, line: "Mia came along." });
  assert.equal(guests.turn(8).again, true);
});

test("while many wait, a visit is two turns, and the line has an end", () => {
  const { guests } = make({ busyAt: 2, waitingMax: 3 });
  ["Ann", "Bob", "Cat"].forEach((n, i) => join(guests, `wallet${i}`, n));
  assert.equal(guests.turnsAhead("wallet2"), 4);
  assert.equal(code(() => join(guests, "wallet3", "Dan")), "full");
  guests.turn(1);
  guests.wrote({ n: 1, line: "Ann came." });
  guests.turn(1);
  guests.wrote({ n: 2, who: "Ann", line: "Hi!" });
  // Two still wait, so nobody welcomes Ann and Bob comes in. Ann is in the story.
  assert.deepEqual([guests.status("wallet0").state, guests.status("wallet0").staying], ["now", true]);
  assert.deepEqual([guests.turn(1).guest.name, guests.turn(1).step], ["Bob", "arrives"]);
});

test("the characters in the story take turns, a few to a chapter", () => {
  const { guests } = make({ room: 2 });
  assert.deepEqual(guests.playing(1), []);
  // Welcomed during chapter 1, all three play in the rest of it.
  welcome(guests, "wA", "Ann", 1, 1);
  welcome(guests, "wB", "Bob", 1, 4);
  welcome(guests, "wC", "Cat", 1, 7);
  assert.deepEqual(names(guests.playing(1)), ["Ann", "Bob", "Cat"]);
  // From then on two a chapter: the ones that played longest ago, then the fewest chapters.
  const seen = [];
  for (let c = 2; c <= 7; c++) seen.push(names(guests.playing(c)).join());
  assert.deepEqual(seen, ["Ann,Bob", "Cat,Ann", "Bob,Cat", "Ann,Bob", "Cat,Ann", "Bob,Cat"]);
  // Asked twice in a chapter, the same two.
  assert.deepEqual(names(guests.playing(7)), ["Bob", "Cat"]);
  // One welcomed now plays in the next chapter too.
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
  const s = guests.status("wA");
  assert.deepEqual([s.said, s.lines.map((l) => l.n)], [2, [3, 20, 21]]);
  // Only its own lines go on its reader's record.
  assert.deepEqual(said, [{ wallet: "wA", name: "Ann", n: 20, who: "Ann", line: "I love the moon!" }]);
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
  assert.deepEqual(guests.listing()[0].about, "a shy cat who loves the moon");
  guests.noteLine("wA", { n: 9, who: "Ann", line: "Welcome, Cat!" });
  assert.deepEqual([guests.saidOf("wA"), guests.saidOf("wB"), guests.saidOf("wC"), guests.saidOf("nobody")], [2, 1, 1, 0]);
});

test("the story holds so many characters; past that the one there longest leaves", () => {
  const { guests, left, clock } = make({ stayMax: 2 });
  welcome(guests, "wA", "Ann", 1, 1);
  welcome(guests, "wB", "Bob", 1, 4);
  welcome(guests, "wC", "Cat", 1, 7);
  assert.deepEqual(names(guests.present), ["Bob", "Cat"]);
  assert.deepEqual(left.map((l) => [l.name, l.why]), [["Ann", "full"]]);
  const s = guests.status("wA");
  assert.deepEqual([s.state, s.last.name, s.again], ["idle", "Ann", 600]);
  // Let go by a full story, it can come back in ten minutes.
  assert.equal(code(() => guests.checkJoin("wA", sheet("Ann"))), "wait");
  clock.t += 10 * 60_000;
  assert.equal(join(guests, "wA", "Ann").name, "Ann");
});

test("the questions for a character in the story say who it is", () => {
  const g = { name: "Mia", trait: "shy", type: "cat", love: "the moon", about: "a shy cat who loves the moon" };
  assert.equal(guestTalks(g, { name: "Ben" }), "What does Mia the cat say to Ben?");
  const cast = [{ name: "Lily", likes: ["kites"] }, { name: "Ben", likes: [] }, { name: "Max", likes: [] }];
  assert.equal(chapterAsk(cast, "One sunny day,", null, [g]), "The story begins: One sunny day, the three friends went out to play with Mia the shy cat. (Lily keeps talking about kites, and Mia about the moon.) What happens first?");
  const leo = { name: "Leo", trait: "happy", type: "girl", love: "towers" };
  assert.equal(chapterAsk([{ name: "Lily", likes: [] }, { name: "Ben", likes: [] }], "Later,", "They waved.", [g, leo]), "The story so far: They waved. The story goes on: Later, the two friends went out to play again with Mia the shy cat and Leo the happy girl. (Mia keeps talking about the moon, and Leo about towers.) What happens next?");
  // Without readers' characters, the question is as it was.
  assert.equal(chapterAsk(cast, "One sunny day,"), "The story begins: One sunny day, the three friends went out to play. (Lily keeps talking about kites.) What happens first?");
});

test("the line and a welcome under way come back after a restart", () => {
  const { guests } = make();
  join(guests, "walletA", "Mia");
  join(guests, "walletB", "Tom");
  guests.turn(1);
  guests.wrote({ n: 1, line: "Mia came along." });
  const again = make().guests;
  again.restore(JSON.parse(JSON.stringify(guests.toJSON())));
  // Mia's welcome starts over, ahead of Tom.
  assert.deepEqual([again.waiting, again.status("walletA").state, again.status("walletA").ahead, again.status("walletB").ahead], [2, "waiting", 0, 1]);
  assert.deepEqual([again.turn(2).guest.name, again.turn(2).step], ["Mia", "arrives"]);
  assert.equal(again.sent, 2);
  // The characters in the story stay in it, and so does who plays in the chapter.
  const { guests: full } = make({ room: 1 });
  welcome(full, "wA", "Ann", 3);
  welcome(full, "wB", "Bob", 3);
  full.playing(4);
  const back = make({ room: 1 }).guests;
  assert.equal(back.restore(JSON.parse(JSON.stringify(full.toJSON()))), true);
  assert.deepEqual([names(back.present), names(back.playing(4)), back.status("wB").staying], [["Ann", "Bob"], names(full.playing(4)), true]);
  // A state saved before characters stayed says so, and its characters can be brought back.
  const before = make().guests;
  assert.equal(before.restore({ pending: [], visit: null, done: [{ wallet: "wA", name: "Ann", lines: [], ended: "2026-12-16T02:28:54.075Z" }], sent: 1 }), false);
  assert.ok(before.stay("wA", { ...sheet("Ann"), about: "a shy cat who loves the moon" }, "Zed", "2026-12-16T02:28:54.075Z"));
  assert.equal(before.stay("wA", sheet("Ann")), null);
  assert.deepEqual([names(before.playing(9)), before.status("wA").staying, before.status("wA").since], [["Ann"], true, "2026-12-16T02:28:54.075Z"]);
  // A line saved before characters belonged to wallets is let go.
  const old = make().guests;
  old.restore({ pending: [{ id: "abc", name: "Zed" }], visit: { guest: { id: "def", name: "Kit" } } });
  assert.equal(old.waiting, 0);
  old.restore(undefined);
});
