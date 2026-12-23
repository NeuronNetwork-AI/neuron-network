// The picture of a reader's character's visit and the page a shared link opens (card.cjs),
// and the visits a profile keeps for them (profiles.cjs). Run with `npm run api:test`.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { Guests } = require("./guests.ts");
const { Profiles } = require("./profiles.ts");
const { Cards, momentOf, wordsFor, sharePage, wrap, balanced, W, H } = require("./card.ts");
const { topics } = require("../story/index.ts").loadCast();

const FONTS = process.env.NEURON_FONTS || path.join(__dirname, "../../../packages/model/weights/fonts");
const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const MIA = { n: 40, name: "Mia", about: "a shy cat who loves the moon", lines: [{ n: 40, who: null, line: "Mia came to play." }, { n: 41, who: "Mia", line: "I love the moon!" }, { n: 42, who: "Lily", line: "Welcome, Mia!" }] };

test("the picture shows the character's own line, or the narrator's if it said nothing", () => {
  assert.deepEqual(momentOf(MIA), { n: 40, name: "Mia", about: "a shy cat who loves the moon", who: "Mia", line: "I love the moon!", own: true });
  // It came in and had nothing to say: the line that brought it in.
  const quiet = momentOf({ ...MIA, lines: MIA.lines.filter((l) => l.who !== "Mia") });
  assert.deepEqual([quiet.who, quiet.line, quiet.own], [null, "Mia came to play.", false]);
  // A line is one line of text, whatever the model put in it.
  assert.equal(momentOf({ ...MIA, lines: [{ n: 41, who: "Mia", line: "  I love\n\tthe   moon!\u0000 " }] }).line, "I love the moon!");
  // No line, no picture.
  for (const none of [null, undefined, {}, { ...MIA, lines: [] }, { ...MIA, lines: [{ n: 41, who: "Mia", line: "  " }] }]) assert.equal(momentOf(none), null);
});

test("a link preview's words say who it is and what it said", () => {
  const w = wordsFor(momentOf(MIA));
  assert.equal(w.title, "Mia is in the live story");
  assert.equal(w.description, "Mia, a shy cat who loves the moon, said: “I love the moon!” Every word is chosen on chain.");
  assert.equal(w.alt, "Mia, a shy cat who loves the moon. Mia said: I love the moon!");
  const quiet = wordsFor(momentOf({ ...MIA, lines: [MIA.lines[0]] }));
  assert.equal(quiet.description, "Mia, a shy cat who loves the moon, came into the story. Every word is chosen on chain.");
  // A long line is cut at a word, not in one.
  const long = wordsFor(momentOf({ ...MIA, lines: [{ n: 41, who: "Mia", line: "moon ".repeat(80) }] }));
  assert.ok(long.description.length <= 200 && long.description.endsWith("moon…"), long.description);
});

test("the page a shared link opens names the picture and sends a person on", () => {
  const site = "https://neuronnetwork.dev";
  const page = sharePage({ site, to: `/profile/?wallet=${WALLET}`, url: `${site}/feed/share/${WALLET}/40`, image: `${site}/feed/card/${WALLET}/40.png`, moment: momentOf(MIA) });
  for (const has of [
    `<meta property="og:image" content="${site}/feed/card/${WALLET}/40.png">`,
    `<meta property="og:title" content="Mia is in the live story">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta property="og:image:width" content="${W}">`,
    `<meta property="og:image:height" content="${H}">`,
    `location.replace("${site}/profile/?wallet=${WALLET}");`,
    `<a href="${site}/profile/?wallet=${WALLET}">`,
  ]) assert.ok(page.includes(has), has);
  // A preview follows a redirect past the picture, so the page isn't one.
  assert.ok(!/http-equiv/i.test(page));
  // No visit to show (an old link, or a wallet with none): the site's own card.
  const bare = sharePage({ site, to: `/profile/?wallet=${WALLET}`, url: `${site}/feed/share/${WALLET}`, image: null, moment: null });
  assert.ok(bare.includes(`<meta property="og:image" content="${site}/brand/og-card.png?v=5">`) && bare.includes("A reader&#39;s character in the live story"));
  // The model's words are text, never markup.
  const sly = sharePage({ site, to: "/profile/", url: site, image: null, moment: momentOf({ ...MIA, lines: [{ n: 41, who: "Mia", line: `"><script>alert(1)</script>` }] }) });
  assert.ok(!sly.includes("<script>alert") && sly.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("the page is written byte for byte as it always was, with a reader's words as text", () => {
  const site = "https://site.test";
  const to = `/profile/?wallet=${WALLET}`;
  const saved = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");
  const moment = momentOf({ ...MIA, lines: [{ n: 41, who: "Mia", line: `"Tom & I" <b>won't</b> stop` }] });
  assert.equal(sharePage({ site, to, url: `${site}/feed/share/${WALLET}/40`, image: `${site}/feed/card/${WALLET}/40.png`, moment }), saved("shared-visit.html"));
  assert.equal(sharePage({ site, to, url: `${site}/feed/share/${WALLET}`, image: null, moment: null }), saved("no-visit.html"));
});

test("a profile keeps its character's latest visits whole", () => {
  const clock = { t: Date.parse("2026-12-12T12:00:00.000Z") };
  let profiles = null;
  const line = new Guests({ cast: [{ id: "lily", name: "Lily" }], loves: Object.keys(topics), now: () => clock.t, limits: { againMs: 0 }, onEnd: (v) => profiles.noteVisit(v) });
  profiles = new Profiles({ line, chain: "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B", limits: { visitsKept: 2 }, now: () => clock.t });
  const come = (character, n) => {
    profiles.apply({ wallet: WALLET, name: null, character });
    line.join(WALLET, line.character(character));
    const v = line.turn(1);
    line.wrote({ n, line: `${v.guest.name} came to play.` });
    line.wrote({ n: n + 1, who: v.guest.name, line: "Hello!" });
    line.wrote({ n: n + 2, who: "Lily", line: "Welcome!" });
  };
  assert.equal(profiles.visitAt(WALLET), null);
  come({ name: "Mia", trait: "shy", type: "cat", love: "the moon" }, 40);
  come({ name: "Tom", trait: "bold", type: "dog", love: "the moon" }, 90);
  // Any turn of a visit names it, and it is still the character that came in then.
  for (const n of [40, 41, 42]) assert.deepEqual([profiles.visitAt(WALLET, n).n, profiles.visitAt(WALLET, n).name, profiles.visitAt(WALLET, n).about], [40, "Mia", "a shy cat who loves the moon"]);
  assert.deepEqual([profiles.visitAt(WALLET).n, profiles.visitAt(WALLET).name], [90, "Tom"]);
  assert.equal(momentOf(profiles.visitAt(WALLET, 41)).line, "Hello!");
  assert.equal(profiles.visitAt(WALLET, 43), null);
  assert.equal(profiles.visitAt("11111111111111111111111111111111"), null);
  // Only the latest are kept, and what the pages get doesn't carry them. (Tom stays in the
  // story after its welcome, so it is taken out before it comes in again.)
  line.leave(WALLET, "changed");
  come({ name: "Tom", trait: "bold", type: "dog", love: "the moon" }, 140);
  assert.equal(profiles.visitAt(WALLET, 40), null);
  assert.equal(profiles.visitAt(WALLET, 91).n, 90);
  assert.equal(profiles.get(WALLET).kept, undefined);
});

test("words wrap between words, and the lines come out even", () => {
  // Every letter is 10 wide here.
  const ctx = { measureText: (s) => ({ width: s.length * 10 }) };
  assert.deepEqual(wrap(ctx, "one two three four five", 100), ["one two", "three four", "five"]);
  assert.deepEqual(wrap(ctx, "abcdefghijklmnop", 100), ["abcdefghij", "klmnop"]);
  assert.deepEqual(wrap(ctx, "hi", 100), ["hi"]);
  assert.deepEqual(balanced(ctx, "aaaa bbbb cccc dddd eeee f", 240), ["aaaa bbbb cccc", "dddd eeee f"]);
});

test("a picture is drawn once, by a second process, and never holds the terminal up", async (t) => {
  // No drawing library or fonts here: no pictures, and that is an answer, not an error.
  const cards = new Cards({ fonts: FONTS, limits: { kept: 2 } });
  t.after(() => cards.stop());
  if (!cards.ready) {
    assert.equal(await cards.picture("a", momentOf(MIA)), null);
    return t.diagnostic(`not drawn here: ${cards.why}`);
  }
  const [one, same] = await Promise.all([cards.picture("a", momentOf(MIA)), cards.picture("a", momentOf(MIA))]);
  assert.ok(one && one === same, "asked for twice at once, drawn once");
  assert.deepEqual([...one.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "a PNG");
  assert.deepEqual([one.readUInt32BE(16), one.readUInt32BE(20)], [W, H]);
  assert.equal(await cards.picture("a", null), one, "kept: not drawn again");
  // Nothing to draw: no picture.
  assert.equal(await cards.picture("b", null), null);
  // Only the newest are kept.
  await cards.picture("c", momentOf(MIA));
  await cards.picture("d", momentOf(MIA));
  assert.deepEqual([...cards.cache.keys()], ["c", "d"]);
  // The second process going away loses what it was drawing and nothing else.
  const lost = cards.picture("e", momentOf(MIA));
  cards.child.kill("SIGKILL");
  assert.equal(await lost, null);
  assert.ok(await cards.picture("f", momentOf(MIA)), "the next picture starts a new one");
});

test("a second process that can't draw says so, and the terminal answers no picture", async (t) => {
  // A script that answers every request with an error stands in for a broken drawing library.
  const fs = require("fs");
  const os = require("os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "card-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const broken = path.join(dir, "broken.cjs");
  fs.writeFileSync(broken, `process.on("message", ({ id }) => process.send({ id, error: "no fonts" })); process.on("disconnect", () => process.exit(0));`);
  const said = [];
  const cards = new Cards({ fonts: FONTS, script: broken, log: (m) => said.push(m) });
  t.after(() => cards.stop());
  cards.why = ""; // as if everything were in place
  assert.equal(await cards.picture("a", momentOf(MIA)), null);
  assert.deepEqual(said, ["a picture wasn't drawn: no fonts"]);
  assert.equal(cards.cache.size, 0);
  // One that never answers is stopped.
  const silent = path.join(dir, "silent.cjs");
  fs.writeFileSync(silent, `process.on("message", () => {}); process.on("disconnect", () => process.exit(0));`);
  const slow = new Cards({ fonts: FONTS, script: silent, limits: { drawMs: 150 } });
  t.after(() => slow.stop());
  slow.why = "";
  assert.equal(await slow.picture("a", momentOf(MIA)), null);
});

test("a hundred and twenty pictures are kept, and past twenty-four waiting one more is turned away", async (t) => {
  const fs = require("fs");
  const os = require("os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "card-limits-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = path.join(dir, "draws.cjs");
  fs.writeFileSync(script, `process.on("message", ({ id }) => process.send({ id, png: "AAAA" })); process.on("disconnect", () => process.exit(0));`);
  const cards = new Cards({ fonts: FONTS, script });
  t.after(() => cards.stop());
  cards.why = "";
  for (let i = 0; i < 121; i++) await cards.picture(`kept ${i}`, momentOf(MIA));
  assert.deepEqual([cards.cache.size, cards.cache.has("kept 0"), cards.cache.has("kept 1")], [120, false, true]);
  const drawn = await Promise.all(Array.from({ length: 25 }, (_, i) => cards.picture(`waiting ${i}`, momentOf(MIA))));
  assert.deepEqual([drawn.filter(Boolean).length, drawn[24]], [24, null]);
});

test("a picture has eight seconds to be drawn", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const cards = new Cards({ fonts: FONTS });
  cards.why = "";
  cards.start = () => { cards.child = { connected: true, send: () => {}, kill: () => {} }; };
  let answer = "waiting";
  const drawing = cards.picture("a", momentOf(MIA)).then((png) => { answer = png; });
  t.mock.timers.tick(7999);
  await Promise.resolve();
  assert.equal(answer, "waiting");
  t.mock.timers.tick(1);
  await drawing;
  assert.equal(answer, null);
});
