"use strict";

const { chapterAsk, turnAsk, readerAsk, guestArrives, guestSays, guestAnswered, guestTalks } = require("./characters.cjs");

const byWait = (n, seed) => (a, b) => (a.spokeAt ?? -1) - (b.spokeAt ?? -1) || ((n + seed) % 2 ? 1 : -1);

function welcomeAsk(visit, who, to) {
  if (visit.step === "arrives") return guestArrives(visit.guest);
  if (visit.step === "speaks") return guestSays(visit.guest, to, visit.again);
  return guestAnswered(who, visit.guest);
}

function planTurn({ n, seed, starts, chapter, chapterTurn, opening, sofar, last, cast, narrator, narration, nextNarration, asks, guests, voiceFor }) {
  // A reader's character being welcomed, if one is under way or next in line (never on the
  // turn that opens a chapter): its welcome takes the next turns. The narrator brings it in,
  // it says a line, and a friend welcomes it. A turn that fails and is written
  // again gets the same step of the same welcome.
  const visit = guests && !starts ? guests.turn(chapter) : null;
  // The readers' characters that play in this chapter. Each has stayed since its welcome and
  // takes turns like the friends, who talk to it too.
  const playing = guests ? guests.playing(chapter).map((e) => voiceFor(e.guest)) : [];
  const speakers = [...cast, ...playing];
  // The narrator opens each chapter and comes in every third turn of it.
  const narrate = starts || (visit ? visit.step === "arrives" : chapterTurn % 3 === 0);
  // A welcome is the friends' to give, so while one is under way only they speak.
  const pool = (visit ? cast : speakers).filter((c) => c !== last).sort(byWait(n, seed));
  // A reader's question comes first, if one waits for someone who may speak now (the
  // narrator on a narrator's turn; never the turn that opens a chapter). It stays in line
  // until its turn ends, so a turn that fails and is written again asks it again.
  const asked = asks && !starts && !visit ? asks.pick(narrate ? [narrator.id] : pool.filter((c) => !c.guest).map((c) => c.id)) : null;
  // The character being welcomed speaks for itself on its own turn.
  const guestVoice = visit && visit.step === "speaks" ? voiceFor(visit.guest) : null;
  const who = narrate ? narrator : guestVoice || (asked ? pool.find((c) => c.id === asked.to) : pool[0]);
  // Whoever spoke last is spoken to, if they're still in the chapter. A character being
  // welcomed speaks to one of the friends, and the friend who answers speaks to it.
  const to = visit && visit.step === "answered" ? { name: visit.guest.name } : last && last !== who && (guestVoice ? cast : speakers).includes(last) ? last : cast.find((c) => c !== who);
  const kind = narrate ? "narration" : "speech";
  const question = starts
    ? chapterAsk(cast, opening, sofar, playing.map((v) => v.guest))
    : visit
      ? welcomeAsk(visit, who, to)
      : asked ? readerAsk(kind, who, asked.text) : who.guest ? guestTalks(who.guest, to) : turnAsk(kind, who, to, narration, nextNarration());
  // On the events and in the record of a reader's character's turns: whose character (its
  // name, the wallet it belongs to and the name on that wallet's profile), and which step of
  // its welcome, or "in" once it has stayed. `name` is the speaker's, on a reader's
  // character's own line (it isn't one of the cast).
  const theirs = visit ? visit.guest : who.guest || null;
  return {
    n, starts, narrate, kind, who, to, question, asked, visit,
    ask: asked ? { id: asked.id, by: asked.wallet, text: asked.text } : undefined,
    guest: theirs ? { name: theirs.name, about: theirs.about, step: visit ? visit.step : "in", wallet: theirs.wallet, by: theirs.by || undefined } : undefined,
    name: who.guest ? who.name : undefined,
    seed: (seed * 1000003 + n * 7919) >>> 0,
    // An answer to a reader is held to what a reader may ask (the model repeats what it's told).
    checked: Boolean(asked || visit || playing.length),
  };
}

module.exports = { planTurn };
