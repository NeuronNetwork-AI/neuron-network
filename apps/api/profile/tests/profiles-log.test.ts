import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { openProfiles } from "../index.ts";
import type { AskNoted } from "../activity.ts";
import type { CharacterSheet } from "../character.ts";
import type { SavedGuests, StoryLine } from "../guests.ts";
import type { OpenProfiles } from "../profiles-log.ts";
import type { SheetInput } from "../profiles.ts";
import { ProfileError } from "../refusals.ts";
import { found } from "../../../../tests/shared/found.ts";

type Sources = Parameters<typeof openProfiles>[0];
type PicksNoted = Parameters<Parameters<Sources["picked"]>[0]>[0];
type Opening = Partial<Omit<Sources, "saved">> & { dir?: string; logged?: boolean; saved?: unknown };
type Reader = { wallet: string; sign: (text: string) => string };

const MINUTE = 60_000;
const START = Date.parse("2026-12-12T12:00:00.000Z");
const CHAPTER = "2026-12-12T11:58:00.000Z";
const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const NEXT_CHAIN = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const CAST = [{ id: "lily", name: "Lily" }, { id: "ben", name: "Ben" }];
const FONTS = process.env.NEURON_FONTS || path.join(import.meta.dirname, "../../../../packages/model/weights/fonts");
const NO_LOG = "profiles last only until this stops: there is no place to keep them (TERMINAL_STATE)";
const CONSONANTS = "bdfgklmnprtvz";
const nameOf = (i: number) => `Zo${CONSONANTS[Math.floor(i / 13) % 13]}e${CONSONANTS[i % 13]}${"aeo"[Math.floor(i / 169)]}`;
const sheet = (name: string, more: Partial<CharacterSheet> = {}): CharacterSheet => ({ name, trait: "shy", type: "cat", love: "the moon", ...more });
const refused = (code: string, more: Partial<Pick<ProfileError, "status" | "message" | "retryIn">> = {}) => (e: unknown) => {
  assert.ok(e instanceof ProfileError);
  assert.deepEqual({ code: e.code, ...Object.fromEntries(Object.keys(more).map((k) => [k, Reflect.get(e, k)])) }, { code, ...more });
  return true;
};
const reader = (seed?: number): Reader => {
  const key = seed ? Keypair.fromSeed(new Uint8Array(32).fill(seed)) : Keypair.generate();
  return { wallet: key.publicKey.toBase58(), sign: (text) => Buffer.from(ed25519.sign(Buffer.from(text), key.secretKey.slice(0, 32))).toString("base64") };
};

const timed = new WeakSet<TestContext>();
function opened(t: TestContext, { dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-profiles-")), logged = true, saved = null, ...deps }: Opening = {}) {
  if (!timed.has(t)) t.mock.timers.enable({ apis: ["Date"], now: START });
  timed.add(t);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "profiles.jsonl");
  const events: Parameters<Sources["emit"]>[0][] = [];
  const said: string[] = [];
  const turn = { ms: 0 };
  const profiles = openProfiles({
    file: logged ? file : null,
    asked: () => {},
    picked: () => {},
    cast: CAST,
    loves: ["the moon", "stars"],
    chain: CHAIN,
    chainNo: () => 7,
    chapterAt: () => CHAPTER,
    turnMs: () => turn.ms,
    saved: saved as SavedGuests | null,
    site: "https://site.test",
    fonts: path.join(dir, "no-fonts"),
    emit: (e) => events.push(e),
    log: (m) => said.push(m),
    ...deps,
  });
  const entries = () => fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { profiles, file, events, said, turn, entries };
}

let clients = 0;
function save(profiles: OpenProfiles, who: Reader, wanted: SheetInput, client = `client ${++clients}`) {
  const { sign } = profiles.prepare({ wallet: who.wallet, visit: true, ...wanted }, client);
  return profiles.submit({ message: sign, signature: who.sign(sign) }, client);
}

function welcome({ guests }: OpenProfiles, { chapter = 1, n = 40 } = {}) {
  const steps: string[] = [];
  for (let at = n; ; at++) {
    const { guest, step } = found(guests.turn(chapter));
    steps.push(step);
    guests.wrote({ n: at, who: { arrives: null, speaks: guest.name, answered: "Lily" }[step], line: `${guest.name} ${step}.` });
    if (guests.staying(guest.wallet)) return steps;
  }
}

test("one signed profile goes into the log, sends the character in and tells the pages", (t) => {
  const { profiles, file, events, entries } = opened(t);
  const who = reader();
  const answer = save(profiles, who, { name: "Zed", character: sheet("mia") });
  assert.match(answer.id, /^[\w-]{12}$/);
  assert.deepEqual([answer.ok, answer.profile.name, answer.profile.character?.about, answer.profile.visit?.state, answer.profile.visit?.ahead], [true, "Zed", "a shy cat who loves the moon", "waiting", 0]);
  assert.deepEqual(entries().map((e) => [e.type, e.wallet, e.name, e.character.name, e.visit]), [["profile", who.wallet, "Zed", "Mia", true]]);
  assert.deepEqual(events[0], { type: "guest", waiting: 1 });
  const { record, ...counts } = profiles.status();
  assert.deepEqual(counts, { profiles: 1, waiting: 1, staying: 0, sent: 1, pictures: false });
  assert.equal(record?.bytes, fs.statSync(file).size);
});

test("a profile the log didn't take doesn't count", (t) => {
  t.mock.method(console, "error", () => {});
  const { profiles, file, events } = opened(t);
  const who = reader();
  fs.mkdirSync(file);
  assert.throws(() => save(profiles, who, { character: sheet("Mia") }), refused("down", { status: 503, message: "Your profile couldn't be saved just now. Send it again in a minute." }));
  assert.deepEqual([profiles.get(who.wallet), profiles.guests.waiting(), events], [null, 0, []]);
});

test("a welcome, the lines after it and leaving all go into the log, with the chain they were on", (t) => {
  const { profiles, entries } = opened(t);
  const who = reader();
  save(profiles, who, { character: sheet("Mia") });
  assert.deepEqual(welcome(profiles), ["arrives", "speaks", "answered"]);
  profiles.guests.noteLine(who.wallet, { n: 50, who: "Mia", line: "The moon is out!" });
  profiles.guests.noteLine(who.wallet, { n: 51, who: "Ben", line: "So it is." });
  t.mock.timers.tick(MINUTE);
  save(profiles, who, { character: sheet("Tom"), visit: false });
  const [, visit, said, , left] = entries();
  assert.deepEqual([visit.type, visit.name, visit.about, visit.lines.map((l: StoryLine) => [l.n, l.who]), visit.chain], ["visit", "Mia", "a shy cat who loves the moon", [[40, null], [41, "Mia"], [42, "Lily"]], 7]);
  assert.deepEqual([said.type, said.name, said.n, said.line, said.chain], ["said", "Mia", 50, "The moon is out!", 7]);
  assert.deepEqual([left.type, left.name, left.why, left.said, left.chain], ["left", "Mia", "changed", 2, 7]);
  assert.deepEqual(profiles.get(who.wallet)?.lines.at(-1), { n: 50, who: "Mia", line: "The moon is out!", at: CHAPTER });
});

test("a new display name keeps the character in the story, and the pages hear of it once", (t) => {
  const { profiles, events } = opened(t);
  const who = reader();
  save(profiles, who, { character: sheet("Mia") });
  welcome(profiles);
  profiles.guests.announce();
  t.mock.timers.tick(MINUTE);
  events.length = 0;
  save(profiles, who, { name: "Zed", character: sheet("Mia"), visit: false });
  profiles.guests.announce();
  assert.deepEqual(events.map((e) => [e.type, "readers" in e && e.readers.map((r) => [r.name, r.by])]), [["readers", [["Mia", "Zed"]]]]);
});

test("the logs alone bring back profiles, questions and picks", (t) => {
  const { profiles, file } = opened(t);
  const who = reader();
  save(profiles, who, { name: "Zed", character: sheet("Mia") });
  welcome(profiles);
  const again = found(opened(t, {
    dir: path.dirname(file),
    asked: (add) => add({ type: "asked", id: "q", wallet: who.wallet, to: "lily", text: "Why?" }),
    picked: (add) => [{ type: "picks", wallet: who.wallet, lines: [{ pick: "good" }, { pick: "not sure" }] }, { type: "other", wallet: who.wallet, lines: [{ pick: "good" }] }].forEach(add),
  }).profiles.get(who.wallet));
  assert.deepEqual([again.name, again.character?.name, again.visits, again.questions.asked, again.picks], ["Zed", "Mia", 1, 1, { sheets: 1, marked: 1 }]);
});

test("a server with no place for the log says so, and still takes profiles", (t) => {
  const { profiles, said } = opened(t, { logged: false });
  assert.equal(said[0], NO_LOG);
  assert.equal(save(profiles, reader(), { character: sheet("Mia") }).ok, true);
  assert.equal(profiles.status().record, null);
});

test("a log that can't be read is reported, and profiles open without what it held", (t) => {
  const { profiles, file, said } = opened(t, { asked: () => { throw new Error("torn"); } });
  assert.equal(said[0], `the profiles' log couldn't be read: ${file}: torn`);
  assert.equal(profiles.status().profiles, 0);
});

test("a damaged entry of the log is passed over, and what follows it is read", (t) => {
  const { profiles, file } = opened(t);
  const [who, other] = [reader(), reader()];
  save(profiles, who, { character: sheet("Mia") });
  const damaged = [null, 7, {}, { type: "profile", wallet: other.wallet }, { type: "visit", wallet: who.wallet, name: "Mia" }, { type: "said", wallet: who.wallet, name: "Mia", n: 9 }];
  fs.appendFileSync(file, [...damaged, { type: "profile", wallet: other.wallet, character: sheet("Tom") }].map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  const asked: Sources["asked"] = (add) => ([null, { type: "asked", id: "q1", wallet: who.wallet, to: "lily", text: "Why?" }] as AskNoted[]).forEach(add);
  const again = opened(t, { dir: path.dirname(file), asked });
  const { visits, said, questions } = found(again.profiles.get(who.wallet));
  assert.deepEqual([visits, said, questions.asked], [1, 0, 1]);
  assert.deepEqual([found(again.profiles.get(other.wallet)).name, again.profiles.get(other.wallet)?.character?.name], [null, "Tom"]);
  assert.deepEqual(again.said.filter((line) => line.includes("couldn't be read")), []);
});

test("a damaged entry of the picks' log is passed over, and the picks after it count", (t) => {
  const picked: Sources["picked"] = (add) => ([
    null,
    { type: "picks", wallet: "a" },
    { type: "picks", wallet: "b", lines: null },
    { type: "picks", wallet: "c", lines: [null, { pick: "good" }] },
    { type: "picks", wallet: "d", lines: [{ pick: "good" }] },
  ] as PicksNoted[]).forEach(add);
  const { profiles, said } = opened(t, { picked });
  assert.deepEqual(["a", "b", "c", "d"].map((wallet) => profiles.get(wallet)?.picks), [{ sheets: 1, marked: 0 }, { sheets: 1, marked: 0 }, { sheets: 1, marked: 1 }, { sheets: 1, marked: 1 }]);
  assert.deepEqual(said.filter((line) => line.includes("couldn't be read")), []);
});

test("the pages are told again when a character that was arriving stays", (t) => {
  const { profiles, events } = opened(t);
  save(profiles, reader(), { character: sheet("Mia") });
  profiles.guests.turn(1);
  profiles.guests.announce();
  profiles.guests.announce();
  welcome(profiles);
  profiles.guests.playing(1);
  profiles.guests.announce();
  assert.deepEqual(events.filter((e) => e.type === "readers").map(({ readers }) => readers.map(({ name, arriving }) => [name, arriving])), [[], [["Mia", true]], [["Mia", undefined]]]);
});

test("characters welcomed before characters stayed come back, if they are still their reader's", (t) => {
  const { profiles, file } = opened(t);
  const [kept, changed] = [reader(), reader()];
  save(profiles, kept, { character: sheet("Mia") });
  save(profiles, changed, { character: sheet("Tom") });
  const saved = { pending: [], done: [{ wallet: kept.wallet, name: "Mia", ended: CHAPTER }, { wallet: changed.wallet, name: "Rex", ended: CHAPTER }] };
  const again = opened(t, { dir: path.dirname(file), saved });
  assert.deepEqual(again.profiles.guests.listing().map((r) => r.name), ["Mia"]);
  assert.ok(again.said.includes("readers' characters stay in the story now: Mia came back"));
});

test("a character that left the story doesn't come back after a restart", (t) => {
  const { profiles, file } = opened(t);
  const who = reader();
  save(profiles, who, { character: sheet("Mia") });
  const saved = { pending: [], present: [], done: [{ wallet: who.wallet, name: "Mia", ended: CHAPTER }] };
  const again = opened(t, { dir: path.dirname(file), saved });
  assert.deepEqual(again.profiles.guests.listing(), []);
});

test("the line and the characters in the story come back after a restart", (t) => {
  const { profiles } = opened(t);
  save(profiles, reader(), { character: sheet("Mia") });
  save(profiles, reader(), { character: sheet("Tom") });
  welcome(profiles);
  const { guests } = opened(t, { saved: JSON.parse(JSON.stringify(profiles.guests)) }).profiles;
  assert.deepEqual([guests.listing().map((r) => r.name), guests.waiting()], [["Mia"], 1]);
});

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const SAVED = JSON.parse(fs.readFileSync(path.join(FIXTURES, "guests.json"), "utf8"));

test("the log and the saved state are written byte for byte as they always were", (t) => {
  const { profiles, file } = opened(t);
  const { guests } = profiles;
  const [mia, tom, kit] = [reader(1), reader(2), reader(3)];
  save(profiles, mia, { name: "Zed 9", character: sheet("mia") });
  for (const line of [{ n: 40, who: null, line: "Mia came to play." }, { n: 41, who: "Mia", line: "I love the moon!" }, { n: 42, who: "Lily", line: "Welcome, Mia!" }]) {
    guests.turn(1);
    guests.wrote(line);
  }
  guests.playing(2);
  guests.noteLine(mia.wallet, { n: 50, who: "Mia", line: "The moon is out!" });
  guests.noteLine(mia.wallet, { n: 51, who: "Ben", line: "So it is." });
  t.mock.timers.tick(MINUTE);
  save(profiles, mia, { character: sheet("Rex", { type: "dog", love: "stars" }), visit: false });
  save(profiles, tom, { character: sheet("Tom", { trait: "bold", type: "robot" }) });
  save(profiles, kit, { name: "Kit-fan", character: sheet("Kit", { type: "dragon" }) });
  guests.turn(3);
  guests.wrote({ n: 60, who: null, line: "Tom came to play." });
  assert.equal(fs.readFileSync(file, "utf8"), fs.readFileSync(path.join(FIXTURES, "profiles.jsonl"), "utf8"));
  assert.equal(`${JSON.stringify(guests)}\n`, fs.readFileSync(path.join(FIXTURES, "guests.json"), "utf8"));
});

test("a log and a state saved by an earlier version are read back", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-profiles-"));
  fs.copyFileSync(path.join(FIXTURES, "profiles.jsonl"), path.join(dir, "profiles.jsonl"));
  const { profiles, entries, said } = opened(t, { dir, saved: SAVED });
  const kept = (seed: number) => found(profiles.get(reader(seed).wallet));
  const [mia, tom, kit] = [kept(1), kept(2), kept(3)];
  assert.deepEqual([mia.name, mia.character?.about, mia.visits, mia.said, mia.lines.map((l) => l.n)], [null, "a shy dog who loves stars", 1, 2, [40, 41, 42, 50]]);
  assert.deepEqual([mia.visit?.state, mia.visit?.was, tom.visit?.state, tom.visit?.ahead, kit.name, kit.visit?.ahead], ["idle", "Mia", "waiting", 0, "Kit-fan", 1]);
  assert.equal(profiles.status().sent, 3);
  const [{ message, signature }] = entries();
  assert.throws(() => profiles.submit({ message, signature }, "one place"), refused("again"));
  assert.ok(!said.some((m) => m.includes("couldn't be read")));
});

test("a reader is told how long the wait is, once a turn has been timed", (t) => {
  const { profiles, turn } = opened(t);
  const [first, second] = [reader(), reader()];
  save(profiles, first, { character: sheet("Mia") });
  save(profiles, second, { character: sheet("Tom") });
  assert.equal(found(profiles.get(second.wallet)).visit?.wait, null);
  turn.ms = 4000;
  assert.deepEqual([profiles.get(first.wallet)?.visit?.wait, profiles.get(second.wallet)?.visit?.wait], [10, 20]);
});

test("a profile signed for the chain before is turned down on the next one", (t) => {
  const { profiles } = opened(t);
  const who = reader();
  const { sign } = profiles.prepare({ wallet: who.wallet, character: sheet("Mia"), visit: true }, "one place");
  profiles.reset(NEXT_CHAIN);
  assert.throws(() => profiles.submit({ message: sign, signature: who.sign(sign) }, "one place"), refused("chain"));
  assert.match(profiles.prepare({ wallet: who.wallet, character: sheet("Mia") }, "one place").sign, new RegExp(`Chain: ${NEXT_CHAIN}`));
});

test("the pages learn what a character is made from, and how many wait", (t) => {
  const { profiles } = opened(t);
  save(profiles, reader(), { character: sheet("Mia") });
  const { nameMin, nameMax, loves, againSecs, displayMin, displayMax, count, waiting } = profiles.info();
  assert.deepEqual({ nameMin, nameMax, loves, againSecs, displayMin, displayMax, count, waiting }, { nameMin: 2, nameMax: 12, loves: ["the moon", "stars"], againSecs: 600, displayMin: 2, displayMax: 20, count: 1, waiting: 1 });
});

test("a finished visit can be shared: the link, the words of the post and the page", async (t) => {
  const { profiles } = opened(t);
  const who = reader();
  save(profiles, who, { character: sheet("Mia") });
  assert.equal(found(profiles.get(who.wallet)).share, undefined);
  welcome(profiles);
  const share = found(profiles.get(who.wallet)?.share);
  assert.equal(share.path, `/feed/share/${who.wallet}/40`);
  assert.match(share.text, /^Meet Mia, a shy cat who loves the moon\./);
  const page = profiles.page(who.wallet, 41);
  for (const has of [`content="https://site.test/feed/share/${who.wallet}/40"`, `https://site.test/profile/?wallet=${who.wallet}`, "Mia is in the live story", "https://site.test/brand/og-card.png"]) assert.ok(page.includes(has), has);
  assert.deepEqual([await profiles.card(who.wallet, 41), await profiles.card(who.wallet, 99)], [null, null]);
});

test("a shared visit gets a picture of its own where it can be drawn", async (t) => {
  if (!fs.existsSync(path.join(FONTS, "Satoshi-Bold.ttf"))) return t.skip("the site's typeface isn't here: NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh");
  const { profiles } = opened(t, { fonts: FONTS });
  const who = reader();
  save(profiles, who, { character: sheet("Mia") });
  welcome(profiles);
  const png = found(await profiles.card(who.wallet, 41));
  assert.deepEqual([png.subarray(1, 4).toString(), png.readUInt32BE(16), png.readUInt32BE(20)], ["PNG", 1200, 630]);
  assert.ok(profiles.page(who.wallet, 41).includes(`content="https://site.test/feed/card/${who.wallet}/40.png"`));
  return assert.equal(profiles.status().pictures, true);
});

test("a wallet changes its profile once a minute", (t) => {
  const { profiles } = opened(t);
  const who = reader();
  save(profiles, who, { character: sheet("Mia"), visit: false });
  t.mock.timers.tick(MINUTE - 1000);
  assert.throws(() => save(profiles, who, { character: sheet("Tom"), visit: false }), refused("wait", { status: 429, retryIn: 1 }));
  t.mock.timers.tick(1000);
  assert.equal(save(profiles, who, { character: sheet("Tom"), visit: false }).ok, true);
});

test("one place sends six signed profiles in ten minutes and forty in a day", (t) => {
  const { profiles } = opened(t);
  let made = 0;
  const one = () => save(profiles, reader(), { character: sheet(nameOf(made++)), visit: false }, "one place");
  for (let i = 0; i < 6; i++) one();
  t.mock.timers.tick(10 * MINUTE - 1);
  assert.throws(one, refused("rate", { status: 429, retryIn: 600 }));
  t.mock.timers.tick(1);
  for (let i = 6; i < 40; i++) {
    one();
    if (i % 6 === 5) t.mock.timers.tick(10 * MINUTE);
  }
  t.mock.timers.tick(10 * MINUTE);
  assert.throws(one, refused("rate", { status: 429, retryIn: undefined }));
  t.mock.timers.tick(24 * 60 * MINUTE);
  assert.equal(one().ok, true);
});

test("a signed profile is good for five minutes, and up to a minute ahead of our clock", (t) => {
  const { profiles } = opened(t);
  const sendAfter = (ms: number) => {
    t.mock.timers.setTime(START + 60 * MINUTE);
    const who = reader();
    const { sign } = profiles.prepare({ wallet: who.wallet, character: sheet("Mia"), visit: false }, who.wallet);
    t.mock.timers.setTime(START + 60 * MINUTE + ms);
    return profiles.submit({ message: sign, signature: who.sign(sign) }, who.wallet).ok;
  };
  assert.equal(sendAfter(5 * MINUTE), true);
  assert.throws(() => sendAfter(5 * MINUTE + 1), refused("stale"));
  assert.equal(sendAfter(-MINUTE), true);
  assert.throws(() => sendAfter(-MINUTE - 1), refused("stale"));
});

test("three hundred characters wait at most, and with ten waiting a welcome is two turns", (t) => {
  const { profiles } = opened(t);
  for (let i = 0; i < 300; i++) save(profiles, reader(), { character: sheet(nameOf(i)) });
  assert.throws(() => save(profiles, reader(), { character: sheet(nameOf(300)) }), refused("full", { status: 429, retryIn: 300 }));
  while (profiles.guests.waiting() > 11) assert.deepEqual(welcome(profiles), ["arrives", "speaks"]);
  assert.deepEqual(welcome(profiles), ["arrives", "speaks"]);
  assert.deepEqual(welcome(profiles), ["arrives", "speaks", "answered"]);
});

test("the story holds twenty-four readers' characters, three to a chapter, and the one let go can come back in ten minutes", (t) => {
  const { profiles, entries } = opened(t);
  const everyone = Array.from({ length: 25 }, () => reader());
  everyone.forEach((who, i) => {
    save(profiles, who, { character: sheet(nameOf(i)) });
    welcome(profiles);
    if (i === 23) assert.equal(profiles.guests.listing().length, 24);
  });
  const [longest] = everyone;
  assert.ok(longest);
  assert.deepEqual([profiles.guests.listing().length, profiles.guests.staying(longest.wallet)], [24, null]);
  assert.deepEqual([entries().at(-1).type, entries().at(-1).why], ["left", "full"]);
  assert.equal(profiles.guests.playing(2).length, 3);
  t.mock.timers.tick(10 * MINUTE - 1000);
  assert.throws(() => save(profiles, longest, { character: sheet(nameOf(0)) }), refused("wait", { status: 429, retryIn: 1 }));
  t.mock.timers.tick(1000);
  assert.equal(save(profiles, longest, { character: sheet(nameOf(0)) }).ok, true);
});

test("a turn of a welcome that comes up empty is tried once more", (t) => {
  const { profiles } = opened(t);
  save(profiles, reader(), { character: sheet("Mia") });
  const step = () => profiles.guests.turn(1)?.step;
  profiles.guests.turn(1);
  profiles.guests.passed();
  assert.equal(step(), "arrives");
  profiles.guests.passed();
  assert.equal(step(), "speaks");
});

test("a profile shows its latest twenty lines and ten questions, and six lines while the character is in the story", (t) => {
  const { profiles } = opened(t);
  const who = reader();
  save(profiles, who, { character: sheet("Mia") });
  welcome(profiles);
  for (let n = 100; n < 121; n++) profiles.guests.noteLine(who.wallet, { n, who: "Mia", line: `Line ${n}.` });
  for (let i = 0; i < 11; i++) profiles.noteAsk({ type: "asked", id: `q${i}`, wallet: who.wallet, to: "lily", text: "Why?" });
  const { lines, questions, visit, said } = found(profiles.get(who.wallet));
  assert.deepEqual([lines.length, lines[0]?.n, visit?.lines?.length, visit?.lines?.[0]?.n, said], [20, 101, 6, 115, 22]);
  assert.deepEqual([questions.asked, questions.recent.length, questions.recent[0]?.id], [11, 10, "q1"]);
  assert.equal(profiles.guests.saidOf(who.wallet), 22);
});

test("a wallet's latest eight visits can be shared", (t) => {
  const { profiles } = opened(t);
  const who = reader();
  for (let i = 0; i < 9; i++) {
    save(profiles, who, { character: sheet(nameOf(i)) });
    welcome(profiles, { n: 100 + i * 10 });
  }
  assert.ok(profiles.page(who.wallet, 100).includes("A reader&#39;s character in the live story"));
  assert.ok(profiles.page(who.wallet, 110).includes(`${nameOf(1)} is in the live story`));
  assert.ok(profiles.page(who.wallet, null).includes(`${nameOf(8)} is in the live story`));
});
