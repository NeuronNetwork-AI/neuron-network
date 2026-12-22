// Readers' characters in the live story.
//
// A reader with a profile (profiles.cjs) has one character of their own: a name they type, and
// three picks from short lists (what the character is like, what it is, and one thing it
// loves). "Mia is a shy cat who loves the moon." Their wallet signs it, and they can send it
// into the story. The characters that were sent wait in a line. When one's turn comes, the
// story welcomes it: the narrator brings it in, it says a line, and one of the friends welcomes
// it. Then it stays. From then on it takes turns like Lily, Ben and Max, and the friends talk
// to it. A few of the readers' characters play in each chapter, so a story full of them still
// reads like a story: with more in the story than that, they take turns, chapter by chapter.
// A character leaves when its reader changes it for another, or when the story is full and it
// has been there longest.
//
// What a reader may send is narrow on purpose. It goes into the model's prompt, onto a public
// page and onto the chain for good, and the model is small enough to repeat what it's told. So
// only the name is typed, it is letters only, and it passes the same word list a reader's
// question does (apps/terminal/words). The rest is picked from lists, and the thing a character loves is
// one of the topics the model is known to write about (cast.json).
//
// This file is the character and the line. Who a wallet is, and the message it signs, are in
// profiles.cjs.

const { blocked } = require("../apps/terminal/words/index.cjs");

const NAME_MIN = 2;
const NAME_MAX = 12;
const TRAITS = ["kind", "shy", "clever", "silly", "sleepy", "bold", "happy"];
const TYPES = ["girl", "boy", "dog", "cat", "robot", "dragon", "bear"];
// Not names: the story's own words for who speaks, and words a sentence would trip on.
const RESERVED = new Set("narrator story reader readers guest guests friend friends system user assistant you he she it they we the and me my nobody everyone".split(" "));
// Found anywhere inside a name. A name is one word, so the worst words are looked for inside
// it; the milder ones in apps/terminal/words only count as the whole name ("Cassie" and "Essex" are names).
const NAME_STEMS = ["hitler", "nazi", "porn", "bitch", "whore", "shit", "penis", "vagina"];

/** Something wrong with a character, worded for the person who made it. `code` is for the page. */
class GuestError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    this.status = extra.status || 400;
    if (extra.retryIn) this.retryIn = extra.retryIn;
  }
}

/** The name as the story will write it ("mia" and "MIA" are "Mia"). Throws a GuestError when
 *  it isn't letters only, is too short or long, is taken by the cast, or is a word the story
 *  won't take. `taken`: the cast's names, lowercase. */
function cleanName(raw, taken = []) {
  const ask = `Give your character a name of ${NAME_MIN} to ${NAME_MAX} letters.`;
  if (typeof raw !== "string") throw new GuestError("name", ask);
  const name = raw.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) throw new GuestError("name", ask);
  if (!/^[A-Za-z]+$/.test(name)) throw new GuestError("name", "A name is letters only, with no spaces.");
  const low = name.toLowerCase();
  if (taken.includes(low)) throw new GuestError("taken", `${name[0].toUpperCase()}${low.slice(1)} is already in the story. Pick another name.`);
  if (RESERVED.has(low) || blocked(low) || NAME_STEMS.some((s) => low.includes(s))) throw new GuestError("blocked", "That name can't go into the story. Try another one.");
  return low[0].toUpperCase() + low.slice(1);
}

/** "a shy cat who loves the moon" */
const aboutOf = ({ trait, type, love }) => `a ${trait} ${type} who loves ${love}`;

const waitWords = (secs) => {
  const mins = Math.ceil(secs / 60);
  return mins <= 1 ? "a minute" : `${mins} minutes`;
};

const DEFAULT_LIMITS = {
  againMs: 10 * 60_000, // a character the full story let go can come back this long after
  waitingMax: 300, // characters in line, for everyone
  busyAt: 10, // with this many waiting, a welcome is two turns (it comes in, it speaks), not three
  tries: 2, // turns the narrator gets to bring a character in, and the character to say its line
  doneKept: 2000, // wallets whose character left the story, remembered
  room: 3, // readers' characters that play in one chapter (and any welcomed during it)
  stayMax: 24, // readers' characters in the story at once: past this, the one there longest leaves
  linesKept: 6, // a character's latest lines while it is in the story, for its reader's profile
};
const sameSheet = (a, b) => Boolean(a && b && a.name === b.name && a.trait === b.trait && a.type === b.type && a.love === b.love);

class Guests {
  /** `cast`: the story's own characters, [{ id, name }]. `loves`: the things a character may
   *  love (the topics the model knows). Told as things happen: `onEnd(visit)`, a character's
   *  welcome is over (it stays on in the story); `onLine(line)`, a line said by or to a
   *  character in the story; `onLeave(left)`, a character left the story. */
  constructor({ cast, loves, limits = {}, now = Date.now, onEnd = null, onLine = null, onLeave = null }) {
    this.taken = cast.map((c) => c.name.toLowerCase());
    this.loves = loves;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.now = now;
    this.onEnd = onEnd;
    this.onLine = onLine;
    this.onLeave = onLeave;
    this.pending = []; // the line, oldest first: { wallet, by, name, trait, type, love, about, at }
    this.visit = null; // the character being welcomed now: { guest, step, tries, chapter, lines }
    this.present = []; // the characters in the story, first in first: { guest, since, played, plays, said, lines }
    this.round = null; // who plays in a chapter: { chapter, wallets }
    this.chapterNow = null; // the chapter the story is on, as the last turn said
    this.done = new Map(); // wallet -> its character that left: { wallet, name, about, lines, ended, why }
    this.sent = 0; // characters sent in since the start
  }

  /** `wallet`'s character, if it is in the story (past its welcome). */
  staying(wallet) {
    return this.present.find((e) => e.guest.wallet === wallet) || null;
  }

  /** The readers' characters in the story, being welcomed or in line, with the wallets they
   *  belong to: a name is one character's at a time. */
  *inStory() {
    for (const e of this.present) yield e.guest;
    if (this.visit) yield this.visit.guest;
    yield* this.pending;
  }

  get waiting() {
    return this.pending.length;
  }

  /** What the page builds its form from. */
  options() {
    return { nameMin: NAME_MIN, nameMax: NAME_MAX, traits: TRAITS, types: TYPES, loves: this.loves, againSecs: Math.round(this.limits.againMs / 1000) };
  }

  /** A character as the story takes it: { name, trait, type, love, about }. Throws a
   *  GuestError if the name won't do or a pick isn't from its list. */
  character({ name, trait, type, love } = {}) {
    const clean = cleanName(name, this.taken);
    if (!TRAITS.includes(trait) || !TYPES.includes(type) || !this.loves.includes(love)) throw new GuestError("sheet", "Pick one from each list.");
    return { name: clean, trait, type, love, about: aboutOf({ trait, type, love }) };
  }

  /** Seconds until `wallet`'s character can come back (0: it can now). Only a character the
   *  full story let go waits; one its reader took out or changed can go back at once. */
  againIn(wallet) {
    const last = this.done.get(wallet);
    if (!last || last.why === "changed") return 0;
    return Math.max(0, Math.ceil((Date.parse(last.ended) + this.limits.againMs - this.now()) / 1000));
  }

  /** Throws a GuestError if `wallet`'s character can't join the line right now. `character`:
   *  the one it would send. A wallet whose character is in the story can send a different
   *  one, which takes its place. A name is one character's at a time in the story and the
   *  line, so the story can tell them apart. */
  checkJoin(wallet, character = null) {
    if (this.pending.some((g) => g.wallet === wallet) || (this.visit && this.visit.guest.wallet === wallet)) throw new GuestError("busy", "Your character is already on its way into the story.", { status: 429 });
    if (character) for (const g of this.inStory()) if (g.wallet !== wallet && g.name === character.name) throw new GuestError("taken", `Another reader's ${character.name} is in the story. Give yours another name.`);
    const here = this.staying(wallet);
    if (here && (!character || sameSheet(here.guest, character))) throw new GuestError("in", `${here.guest.name} is in the story already.`, { status: 429 });
    if (here) return; // a new character for the one in the story: it goes in its place
    const again = this.againIn(wallet);
    if (again > 0) throw new GuestError("wait", `Your character can come back in ${waitWords(again)}.`, { status: 429, retryIn: again });
    if (this.pending.length >= this.limits.waitingMax) throw new GuestError("full", "A lot of characters are waiting. Try again in a few minutes.", { status: 429, retryIn: 300 });
  }

  /** `wallet`'s character joins the line. `character` is what `character()` gave; `by` is the
   *  name on the wallet's profile, if it has one. A character of the wallet's that is in the
   *  story leaves it: the new one comes in instead. */
  join(wallet, character, by = null) {
    this.checkJoin(wallet, character);
    if (this.staying(wallet)) this.leave(wallet, "changed");
    const guest = { wallet, by, ...character, at: new Date(this.now()).toISOString() };
    this.pending.push(guest);
    this.sent += 1;
    return guest;
  }

  /** Turns a visit takes right now: three, or two while many wait. */
  get visitTurns() {
    return this.pending.length >= this.limits.busyAt ? 2 : 3;
  }

  /** How many turns of the story come before `wallet`'s character's first turn, or null if
   *  it isn't in line. */
  turnsAhead(wallet) {
    const i = this.pending.findIndex((g) => g.wallet === wallet);
    if (i < 0) return null;
    const order = ["arrives", "speaks", "answered"];
    const left = this.visit ? Math.max(1, this.visitTurns - order.indexOf(this.visit.step)) : 0;
    return left + i * this.visitTurns;
  }

  /** Where `wallet`'s character is: in line, in the story now (being welcomed, or `staying`
   *  after that, with how many lines it has said there), or neither, with the time it was in
   *  last and how many seconds until it can come back. */
  status(wallet) {
    const i = this.pending.findIndex((g) => g.wallet === wallet);
    if (i >= 0) return { state: "waiting", ahead: i + (this.visit ? 1 : 0), turns: this.turnsAhead(wallet) };
    if (this.visit && this.visit.guest.wallet === wallet) return { state: "now", lines: this.visit.lines };
    const here = this.staying(wallet);
    if (here) return { state: "now", staying: true, since: here.since, said: here.said, lines: here.lines };
    return { state: "idle", last: this.done.get(wallet) || null, again: this.againIn(wallet) };
  }

  // ---- the story's side -----------------------------------------------------------------

  /** The welcome the story's next turn belongs to, if any: the one under way, or the next
   *  character in line coming in. `step` is "arrives" (the narrator brings it in), "speaks"
   *  (its own line) or "answered" (a friend welcomes it). `again`: a new chapter began since
   *  it came in, so the story no longer holds who it is. Asking twice gives the same answer:
   *  a welcome moves on only when `wrote` or `passed` says its turn is over. */
  turn(chapter) {
    this.chapterNow = chapter;
    if (!this.visit) {
      const guest = this.pending.shift();
      if (!guest) return null;
      this.visit = { guest, step: "arrives", tries: 0, chapter, lines: [] };
    }
    const v = this.visit;
    return { guest: v.guest, step: v.step, again: v.step !== "arrives" && v.chapter !== chapter };
  }

  /** The visit's turn ended with a line (`who`: the speaker's name, or null for the narrator). */
  wrote({ n, who = null, line }) {
    if (!this.visit) return;
    this.visit.lines.push({ n, who, line });
    this.advance();
  }

  /** The visit's turn ended without a line. Coming in and the character's own line are each
   *  tried once more; then the story moves on. */
  passed() {
    if (!this.visit) return;
    const v = this.visit;
    if (v.step !== "answered" && ++v.tries < this.limits.tries) return;
    this.advance();
  }

  advance() {
    const v = this.visit;
    v.tries = 0;
    if (v.step === "arrives") v.step = "speaks";
    else if (v.step === "speaks" && this.pending.length < this.limits.busyAt && v.lines.some((l) => l.who === v.guest.name)) v.step = "answered";
    else this.end();
  }

  /** The welcome is over. The character stays: it plays in the rest of this chapter, and
   *  from then on in its share of the chapters. */
  end() {
    const v = this.visit;
    this.visit = null;
    const ended = { wallet: v.guest.wallet, name: v.guest.name, about: v.guest.about, lines: v.lines, ended: new Date(this.now()).toISOString() };
    if (this.onEnd) this.onEnd(ended);
    const chapter = this.chapterNow ?? v.chapter;
    // As if it last played the chapter before, with no chapters to its name: it plays in the
    // next chapter too, ahead of the ones that played in this one.
    this.present.push({ guest: v.guest, since: ended.ended, played: chapter - 1, plays: 0, said: v.lines.filter((l) => l.who === v.guest.name).length, lines: v.lines.slice(-this.limits.linesKept) });
    if (this.round && this.round.chapter === chapter) this.round.wallets.push(v.guest.wallet);
    while (this.present.length > this.limits.stayMax) this.leave(this.present[0].guest.wallet, "full");
  }

  /** A character comes into the story without a welcome: one that was welcomed before
   *  characters stayed (the terminal brings those back once). */
  stay(wallet, character, by = null, since = null) {
    if (this.staying(wallet) || [...this.inStory()].some((g) => g.wallet === wallet)) return null;
    const entry = { guest: { wallet, by, ...character, at: since || new Date(this.now()).toISOString() }, since: since || new Date(this.now()).toISOString(), played: null, plays: 0, said: 0, lines: [] };
    this.present.push(entry);
    this.done.delete(wallet);
    while (this.present.length > this.limits.stayMax) this.leave(this.present[0].guest.wallet, "full");
    return entry;
  }

  /** `wallet`'s character leaves the story: `why` is "changed" (its reader changed it or took
   *  it out) or "full" (the story is full and it had been there longest). */
  leave(wallet, why) {
    const i = this.present.findIndex((e) => e.guest.wallet === wallet);
    if (i < 0) return null;
    const [e] = this.present.splice(i, 1);
    if (this.round) this.round.wallets = this.round.wallets.filter((w) => w !== wallet);
    const left = { wallet, name: e.guest.name, about: e.guest.about, lines: e.lines, said: e.said, ended: new Date(this.now()).toISOString(), why };
    this.done.delete(wallet);
    this.done.set(wallet, left);
    while (this.done.size > this.limits.doneKept) this.done.delete(this.done.keys().next().value);
    if (this.onLeave) this.onLeave(left);
    return left;
  }

  /** The readers' characters that play in `chapter`: up to `room` of the ones in the story,
   *  and any welcomed during it. They take turns: the ones that played longest ago come first,
   *  then the ones with the fewest chapters, then the ones that came first. Asking again in
   *  the same chapter gives the same ones. */
  playing(chapter) {
    if (!this.round || this.round.chapter !== chapter) {
      const order = this.present
        .map((e, i) => ({ e, i }))
        .sort((a, b) => (a.e.played ?? -Infinity) - (b.e.played ?? -Infinity) || (a.e.plays || 0) - (b.e.plays || 0) || a.i - b.i)
        .slice(0, this.limits.room)
        .map(({ e }) => e);
      for (const e of order) {
        e.played = chapter;
        e.plays = (e.plays || 0) + 1;
      }
      this.round = { chapter, wallets: order.map((e) => e.guest.wallet) };
    }
    return this.round.wallets.map((w) => this.staying(w)).filter(Boolean);
  }

  /** A line of the story that a character in it said (`who` its name) or that was said to it,
   *  kept for where its reader sees it. Its own lines go on its reader's record (`onLine`). */
  noteLine(wallet, { n, who = null, line }) {
    const e = this.staying(wallet);
    if (!e) return;
    e.lines.push({ n, who, line });
    if (e.lines.length > this.limits.linesKept) e.lines.splice(0, e.lines.length - this.limits.linesKept);
    if (who !== e.guest.name) return;
    e.said += 1;
    if (this.onLine) this.onLine({ wallet, name: e.guest.name, n, who, line });
  }

  /** How many lines `wallet`'s character has said in the story (its welcome included). */
  saidOf(wallet) {
    const e = this.staying(wallet);
    if (e) return e.said;
    const v = this.visit;
    return v && v.guest.wallet === wallet ? v.lines.filter((l) => l.who === v.guest.name).length : 0;
  }

  /** The readers' characters in the story, for the pages: the ones that stayed, with whether
   *  they play in this chapter, and the one being welcomed (`arriving`). */
  listing() {
    const now = new Set(this.round ? this.round.wallets : []);
    const out = this.present.map((e) => ({ name: e.guest.name, about: e.guest.about, by: e.guest.by || null, wallet: e.guest.wallet, lines: e.said, playing: now.has(e.guest.wallet) }));
    const v = this.visit;
    if (v) out.push({ name: v.guest.name, about: v.guest.about, by: v.guest.by || null, wallet: v.guest.wallet, lines: this.saidOf(v.guest.wallet), playing: true, arriving: true });
    return out;
  }

  // ---- across a restart -----------------------------------------------------------------

  toJSON() {
    return { pending: this.pending, visit: this.visit, present: this.present, round: this.round, done: [...this.done.values()].slice(-200), sent: this.sent };
  }

  /** Back after a stop. Returns false for a state saved before characters stayed (it has no
   *  `present`): the terminal then brings back the characters that were welcomed. */
  restore(saved) {
    if (!saved) return true;
    const whole = (g) => g && typeof g.wallet === "string" && typeof g.name === "string";
    this.pending = (Array.isArray(saved.pending) ? saved.pending : []).filter(whole);
    // A welcome the stop cut short starts over: its turn is written again from the top.
    if (saved.visit && whole(saved.visit.guest)) this.pending.unshift(saved.visit.guest);
    this.present = (Array.isArray(saved.present) ? saved.present : []).filter((e) => e && whole(e.guest)).map((e) => ({ said: 0, lines: [], played: null, plays: 0, ...e }));
    this.round = saved.round && Array.isArray(saved.round.wallets) ? saved.round : null;
    this.done = new Map((saved.done || []).filter((d) => d && d.wallet).map((d) => [d.wallet, d]));
    this.sent = saved.sent || 0;
    return Array.isArray(saved.present);
  }
}

module.exports = { Guests, GuestError, cleanName, aboutOf, sameSheet, TRAITS, TYPES, NAME_MIN, NAME_MAX, NAME_STEMS };
