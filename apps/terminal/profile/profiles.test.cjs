// Readers' profiles (profiles.cjs): the message a wallet signs, what a display name may be,
// one character per wallet, and what a profile shows. Run with `npm run terminal:test`.
const test = require("node:test");
const assert = require("node:assert");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { Guests, sameSheet } = require("./guests.cjs");
const { Profiles, ProfileError, cleanDisplay, buildMessage, parseMessage } = require("./profiles.cjs");
const { loadCast } = require("../../../llm/characters.cjs");

const CAST = [{ id: "lily", name: "Lily" }, { id: "ben", name: "Ben" }, { id: "max", name: "Max" }, { id: "narrator", name: "Narrator" }];
const LOVES = Object.keys(loadCast().topics);
const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const MIA = { name: "Mia", trait: "shy", type: "cat", love: "the moon" };
const sign = (kp, message) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
const code = (fn) => {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof ProfileError, `expected a ProfileError, got ${e}`);
    return e.code;
  }
  return null;
};
/** Profiles over a line, the way profiles-log.cjs joins them: a signed profile is checked, takes
 *  effect, and sends the character in if it says so. */
function site(limits = {}) {
  const clock = { t: Date.parse("2026-12-12T12:00:00.000Z") };
  const log = [];
  let profiles = null;
  const line = new Guests({
    cast: CAST,
    loves: LOVES,
    now: () => clock.t,
    onEnd: (v) => { profiles.noteVisit(v); log.push({ type: "visit", ...v }); },
    onLine: (l) => { const said = { wallet: l.wallet, name: l.name, n: l.n, line: l.line, at: new Date(clock.t).toISOString() }; profiles.noteSaid(said); log.push({ type: "said", ...said }); },
    onLeave: (l) => log.push({ type: "left", wallet: l.wallet, name: l.name, why: l.why }),
  });
  profiles = new Profiles({ line, chain: CHAIN, limits, now: () => clock.t });
  const save = (kp, sheet = {}, client = "1.1.1.1") => {
    const wallet = kp.publicKey.toBase58();
    const message = profiles.prepare({ wallet, character: MIA, visit: true, ...sheet }, client);
    const entry = profiles.check({ message, signature: sign(kp, message) }, client);
    log.push({ at: new Date(clock.t).toISOString(), ...entry });
    const p = profiles.apply(entry);
    const here = line.staying(wallet);
    if (entry.visit) line.join(wallet, p.character, p.name);
    else if (here && !sameSheet(here.guest, p.character)) line.leave(wallet, "changed");
    else if (here) here.guest.by = p.name || null;
    return entry;
  };
  /** The story writes the visit of whoever is next: it comes in, speaks, and is welcomed. */
  const visit = (n = 1) => {
    const v = line.turn(1);
    line.wrote({ n, line: `${v.guest.name} came to play.` });
    line.wrote({ n: n + 1, who: v.guest.name, line: "Hello!" });
    line.wrote({ n: n + 2, who: "Lily", line: "Welcome!" });
  };
  return { profiles, line, clock, log, save, visit };
}

test("the message a wallet signs says everything it does, in plain text", () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const fields = { name: "Zed 9", character: MIA, visit: true, wallet, chain: CHAIN, time: "2026-12-12T12:00:00.000Z" };
  const message = buildMessage(fields);
  assert.equal(
    message,
    `Neuron Network: my profile\n\nName: Zed 9\nCharacter: Mia, a shy cat who loves the moon\nSend it into the story: yes\n\nWallet: ${wallet}\nChain: ${CHAIN}\nTime: 2026-12-12T12:00:00.000Z\n\nSigning this costs nothing and moves no funds. Your profile and wallet address are public.`
  );
  assert.deepEqual(parseMessage(message), fields);
  // No display name: no line for one.
  const bare = buildMessage({ ...fields, name: null, visit: false });
  assert.ok(!bare.includes("Name:") && bare.includes("Send it into the story: no"));
  assert.deepEqual(parseMessage(bare), { ...fields, name: null, visit: false });
  // Anything that isn't exactly such a message is nothing.
  for (const bad of [message + "\n", message.replace("shy", "evil"), message.replace("yes", "maybe"), message.replace("Mia,", "Mia Rose,"), message.replace("Name: Zed 9", "Name: <b>"), "", null, 7]) assert.equal(parseMessage(bad), null);
});

test("a display name is letters and numbers, and can't pass for ours", () => {
  assert.equal(cleanDisplay("  Zed   the 2nd "), "Zed the 2nd");
  assert.equal(cleanDisplay("moon_cat-7"), "moon_cat-7");
  for (const none of [undefined, null, "", "   "]) assert.equal(cleanDisplay(none), null);
  for (const bad of ["Z", "a".repeat(21), "Zed!", "Zed  -x", "-Zed", "Zed.", "zed@home", "Zoë", "x.com", 7]) assert.equal(code(() => cleanDisplay(bad)), "display", String(bad));
  for (const bad of ["Neuron Team", "neur0n", "Official Zed", "Admin", "The Narrator", "Shit Head", "sh1thead", "Sol Ana", "token guy", "H1tler"]) assert.equal(code(() => cleanDisplay(bad)), "blocked", bad);
});

test("one signature makes the profile and sends the character into the story", () => {
  const { profiles, line, save, visit } = site();
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  assert.equal(profiles.get(wallet), null);
  const entry = save(kp, { character: { ...MIA, name: "mia" } });
  assert.deepEqual([entry.type, entry.wallet, entry.name, entry.character, entry.visit, entry.chain], ["profile", wallet, null, MIA, true, CHAIN]);
  assert.match(entry.id, /^[A-Za-z0-9_-]{12}$/);
  assert.equal(line.status(wallet).state, "waiting");
  let p = profiles.get(wallet);
  assert.deepEqual([p.name, p.character.about, p.visits, p.said, p.since], [null, "a shy cat who loves the moon", 0, 0, "2026-12-12T12:00:00.000Z"]);
  visit(40);
  p = profiles.get(wallet);
  assert.deepEqual([p.visits, p.said, p.lines.map((l) => [l.n, l.who])], [1, 1, [[40, null], [41, "Mia"], [42, "Lily"]]]);
  assert.equal(profiles.count, 1);
});

test("a wallet has one character, which stays in the story and can be changed", () => {
  const { profiles, line, clock, save, visit, log } = site();
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  save(kp);
  // It's in the line: it can't be sent again, and saving the same profile changes nothing.
  assert.equal(code(() => save(kp)), "busy");
  assert.equal(code(() => save(kp, { visit: false })), "same");
  visit();
  // Welcomed, it stays: it is in the story, so it can't be sent in again.
  assert.equal(code(() => save(kp)), "in");
  assert.equal(line.status(wallet).staying, true);
  // Its lines from then on go on the profile, and into the log.
  line.noteLine(wallet, { n: 30, who: "Mia", line: "The moon is out!" });
  line.noteLine(wallet, { n: 31, who: "Ben", line: "So it is, Mia." });
  let p = profiles.get(wallet);
  assert.deepEqual([p.visits, p.said, p.lines.map((l) => l.n)], [1, 2, [1, 2, 3, 30]]);
  assert.deepEqual(log.filter((e) => e.type === "said").map((e) => [e.name, e.n, e.line]), [["Mia", 30, "The moon is out!"]]);
  // A new display name keeps the same character in the story, a minute after the last change.
  clock.t += 61_000;
  save(kp, { visit: false, name: "Zed" });
  assert.deepEqual([line.staying(wallet).guest.name, line.staying(wallet).guest.by], ["Mia", "Zed"]);
  // A new character sent in takes Mia's place at once.
  save(kp, { name: "Zed", character: { ...MIA, name: "Tom", type: "robot" } });
  assert.deepEqual([line.staying(wallet), line.pending[0].name, line.pending[0].by, line.pending[0].wallet], [null, "Tom", "Zed", wallet]);
  assert.deepEqual(log.filter((e) => e.type === "left").map((e) => [e.name, e.why]), [["Mia", "changed"]]);
  visit(50);
  p = profiles.get(wallet);
  assert.deepEqual([p.visits, p.said, p.lines.length, p.lines[5].who], [2, 3, 7, "Tom"]);
  // Changed without being sent in, the character in the story leaves it.
  clock.t += 61_000;
  save(kp, { visit: false, name: "Zed", character: { ...MIA, name: "Kit", type: "dragon" } });
  assert.deepEqual([line.staying(wallet), line.status(wallet).state, line.againIn(wallet)], [null, "idle", 0]);
});

test("what a profile may not be", () => {
  const { profiles, save, clock } = site();
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  assert.equal(code(() => profiles.prepare({ wallet: "nope", character: MIA })), "wallet");
  assert.equal(code(() => profiles.prepare({ wallet })), "name");
  assert.equal(code(() => profiles.prepare({ wallet, character: { ...MIA, name: "Lily" } })), "taken");
  assert.equal(code(() => profiles.prepare({ wallet, character: { ...MIA, name: "Hitler" } })), "blocked");
  assert.equal(code(() => profiles.prepare({ wallet, character: { ...MIA, love: "money" } })), "sheet");
  assert.equal(code(() => profiles.prepare({ wallet, character: MIA, name: "Neuron Team" })), "blocked");
  // A display name belongs to the wallet that took it, whatever the capitals.
  save(kp, { name: "Zed" });
  const other = Keypair.generate();
  assert.equal(code(() => save(other, { name: "ZED" })), "taken");
  // Nor can its character's name, while that is in the story or on its way.
  assert.equal(code(() => save(other, { name: "Zed-2" })), "taken");
  save(other, { name: "Zed-2", character: { ...MIA, name: "Tom" } });
  // The first wallet lets it go; the other can take it then.
  clock.t += 61_000;
  save(kp, { visit: false, name: "" });
  clock.t += 61_000;
  save(other, { visit: false, name: "zed" });
  assert.deepEqual([profiles.get(wallet).name, profiles.get(other.publicKey.toBase58()).name], [null, "zed"]);
});

test("a profile needs its own wallet's signature, fresh, once, for this chain", () => {
  const { profiles, clock } = site();
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  const message = profiles.prepare({ wallet, character: MIA, visit: true });
  const signature = sign(kp, message);
  assert.equal(code(() => profiles.check({ message, signature: sign(Keypair.generate(), message) })), "signature");
  assert.equal(code(() => profiles.check({ message: message.replace("shy", "bold"), signature })), "signature");
  assert.equal(code(() => profiles.check({ message: message + " ", signature })), "message");
  assert.equal(code(() => profiles.check({})), "message");
  assert.equal(code(() => profiles.check({ message: buildMessage({ name: null, character: MIA, visit: true, wallet, chain: wallet, time: new Date(clock.t).toISOString() }), signature })), "chain");
  clock.t += 6 * 60_000;
  assert.equal(code(() => profiles.check({ message, signature })), "stale");
  clock.t -= 6 * 60_000;
  const entry = profiles.check({ message, signature });
  profiles.apply(entry);
  assert.equal(code(() => profiles.check({ message, signature })), "again");
});

test("one place can't make profiles without end", () => {
  const { save, clock } = site({ clientPer10Min: 2, clientPerDay: 3 });
  const kept = { visit: false };
  save(Keypair.generate(), kept, "9.9.9.9");
  save(Keypair.generate(), kept, "9.9.9.9");
  assert.equal(code(() => save(Keypair.generate(), kept, "9.9.9.9")), "rate");
  save(Keypair.generate(), kept, "8.8.8.8");
  clock.t += 11 * 60_000;
  save(Keypair.generate(), kept, "9.9.9.9");
  clock.t += 11 * 60_000;
  assert.equal(code(() => save(Keypair.generate(), kept, "9.9.9.9")), "rate");
});

test("a profile shows what its wallet has done: questions and picks too", () => {
  const { profiles, save } = site();
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  // Counted for a wallet before it has a profile, so nothing it did is lost.
  profiles.noteAsk({ type: "asked", id: "q1", wallet, to: "lily", text: "What is your favourite star?", at: "2026-12-10T00:00:00.000Z" });
  profiles.noteAsk({ type: "answered", id: "q1", wallet, n: 77, line: "The bright one." });
  profiles.noteAsk({ type: "asked", id: "q2", wallet, to: "ben", text: "Do you like kites?" });
  profiles.noteAsk({ type: "unanswered", id: "q2", wallet });
  profiles.notePicks(wallet, [{ pick: "good" }, { pick: "not good" }, { pick: "not sure" }]);
  let p = profiles.get(wallet);
  assert.deepEqual([p.name, p.character, p.since, p.questions.asked, p.questions.answered, p.picks], [null, null, null, 2, 1, { sheets: 1, marked: 2 }]);
  assert.deepEqual(p.questions.recent[0], { id: "q1", to: "lily", text: "What is your favourite star?", at: "2026-12-10T00:00:00.000Z", n: 77, line: "The bright one." });
  save(kp, { name: "Zed" });
  p = profiles.get(wallet);
  assert.deepEqual([p.name, p.character.name, p.questions.asked, p.picks.marked], ["Zed", "Mia", 2, 2]);
});

test("the log alone brings every profile back", () => {
  const { profiles, log, save, visit, clock } = site();
  const a = Keypair.generate();
  const b = Keypair.generate();
  save(a, { name: "Zed" });
  save(b, { character: { ...MIA, name: "Tom" } });
  visit(10);
  visit(13);
  clock.t += 11 * 60_000;
  save(a, { name: "Zed", character: { ...MIA, name: "Kit", type: "dragon" } });
  const again = site().profiles;
  for (const e of JSON.parse(JSON.stringify(log))) again.addLogged(e);
  for (const w of [a, b].map((k) => k.publicKey.toBase58())) assert.deepEqual(again.get(w), profiles.get(w));
  const p = again.get(a.publicKey.toBase58());
  assert.deepEqual([p.name, p.character.about, p.visits, p.since], ["Zed", "a shy dragon who loves the moon", 1, "2026-12-12T12:00:00.000Z"]);
  // A signature the log holds can't be sent again.
  assert.equal(again.seen.size, 3);
  again.addLogged({ type: "other" });
  again.addLogged(null);
});

test("a copy of the log checks out, or says what's wrong with it", (t) => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { Transcript } = require("../record/index.cjs");
  const { check } = require("../../../llm/profiles-backup.cjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "profiles-copy-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { log, save, visit, clock } = site();
  const [a, b] = [Keypair.generate(), Keypair.generate()];
  const address = (kp) => kp.publicKey.toBase58();
  save(a, { name: "Zed" });
  save(b, { character: { ...MIA, name: "Tom" } });
  visit(10);
  visit(13);
  clock.t += 11 * 60_000;
  save(a, { name: "Zed", character: { ...MIA, name: "Kit", type: "dragon" }, visit: false });
  // The log as the terminal keeps it, and the story those visits were written into.
  const kept = new Transcript(path.join(dir, "profiles.jsonl"));
  for (const e of log) kept.add(e);
  const story = new Transcript(path.join(dir, "story.jsonl"));
  story.add({ type: "start", chain: 2, next: 10 });
  for (const e of log) if (e.type === "visit") for (const l of e.lines) story.add({ chain: 2, type: "line", n: l.n, line: l.line });
  const c = check(kept.file, story.file);
  assert.deepStrictEqual(c.problems, []);
  assert.deepStrictEqual([c.signed, c.wallets, c.named, c.visits, c.lines, c.inStory], [3, 2, 1, 2, 6, 6]);
  assert.deepStrictEqual([c.bytes, c.head], [kept.info().bytes, kept.info().head]);
  // Without a copy of the story, or with one that stops early, the lines just aren't all found.
  assert.strictEqual(check(kept.file).inStory, null);
  const short = path.join(dir, "short.jsonl");
  fs.writeFileSync(short, fs.readFileSync(story.file, "utf8").split("\n").slice(0, 3).join("\n") + "\n");
  assert.deepStrictEqual([check(kept.file, short).problems, check(kept.file, short).inStory], [[], 2]);

  // The last entry changed in a copy (nothing follows it, so only its own checks can tell).
  const raw = fs.readFileSync(kept.file, "utf8").split("\n").filter(Boolean);
  const last = JSON.parse(raw[4]);
  assert.deepStrictEqual([last.type, last.character.name, last.visit], ["profile", "Kit", false]);
  const copy = path.join(dir, "copy.jsonl");
  const problems = (entry) => {
    fs.writeFileSync(copy, `${raw.slice(0, 4).join("\n")}\n${JSON.stringify(entry)}\n`);
    return check(copy, story.file).problems;
  };
  assert.deepStrictEqual(problems(last), []);
  const says = ["entry 5: the message doesn't say what the entry says"];
  assert.deepStrictEqual(problems({ ...last, character: { ...last.character, type: "cat" } }), says);
  assert.deepStrictEqual(problems({ ...last, name: "Zod" }), says);
  assert.deepStrictEqual(problems({ ...last, visit: true }), says);
  assert.deepStrictEqual(problems({ ...last, wallet: address(b) }), says);
  assert.deepStrictEqual(problems({ ...last, signature: JSON.parse(raw[0]).signature }), [`entry 5: the signature isn't ${address(a)}'s`]);
  assert.deepStrictEqual(problems({ ...last, id: JSON.parse(raw[0]).id }), ["entry 5: its id isn't its signature's"]);
  // A visit of a character its wallet never signed.
  const visited = JSON.parse(raw[2]);
  assert.strictEqual(visited.type, "visit");
  fs.writeFileSync(copy, `${raw.slice(0, 2).join("\n")}\n${JSON.stringify({ ...visited, name: "Rex" })}\n`);
  assert.deepStrictEqual(check(copy).problems, [`entry 3: a visit of Rex, a character ${visited.wallet} hadn't signed`]);
  // An entry changed in the middle shows in the chain of entries as well.
  fs.writeFileSync(copy, `${JSON.stringify({ ...JSON.parse(raw[0]), at: "2020-01-01T00:00:00.000Z" })}\n${raw.slice(1).join("\n")}\n`);
  assert.deepStrictEqual(check(copy, story.file).problems, ["entry 2 doesn't follow the entry before it"]);
  // A story that holds another line under a visit's turn number.
  const other = new Transcript(path.join(dir, "other.jsonl"));
  for (const e of log) if (e.type === "visit") for (const l of e.lines) other.add({ chain: 2, type: "line", n: l.n, line: l.n === 14 ? "Something else." : l.line });
  assert.deepStrictEqual(check(kept.file, other.file).problems, ["turn 14 of a character's isn't that line in the story"]);
});

test("a copy of the log checks the lines a character said while it stayed in the story", (t) => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { Transcript } = require("../record/index.cjs");
  const { check } = require("../../../llm/profiles-backup.cjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "profiles-said-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { log, line, save, visit } = site();
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  save(kp, { character: { ...MIA, name: "Tom" } });
  visit(10);
  line.noteLine(wallet, { n: 20, who: "Tom", line: "Hello again!" });
  line.noteLine(wallet, { n: 21, who: "Lily", line: "Hi, Tom." });
  const kept = new Transcript(path.join(dir, "profiles.jsonl"));
  for (const e of log) kept.add(e);
  const story = new Transcript(path.join(dir, "story.jsonl"));
  for (const e of log) for (const l of e.type === "visit" ? e.lines : e.type === "said" ? [e] : []) story.add({ chain: 2, type: "line", n: l.n, line: l.line });
  const c = check(kept.file, story.file);
  assert.deepStrictEqual([c.problems, c.visits, c.lines, c.inStory], [[], 1, 4, 4]);
  // A line of a character its wallet never signed.
  const raw = fs.readFileSync(kept.file, "utf8").split("\n").filter(Boolean);
  const copy = path.join(dir, "copy.jsonl");
  fs.writeFileSync(copy, `${raw.slice(0, 2).join("\n")}\n${JSON.stringify({ ...JSON.parse(raw[2]), name: "Rex" })}\n`);
  assert.deepStrictEqual(check(copy).problems, [`entry 3: a line of Rex, a character ${wallet} hadn't signed`]);
});
