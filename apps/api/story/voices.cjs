"use strict";

const GUEST_VOICES_MAX = 200;
const LINES_KEPT = 50;

function castVoices({ characters, narrator }) {
  const voice = (c) => ({ ...c, likes: [], lines: [], tokens: 0 });
  const cast = characters.map(voice);
  const teller = voice(narrator);
  return { cast, narrator: teller, all: [...cast, teller] };
}

const savedVoices = (voices) => voices.map((v) => ({ id: v.id, likes: v.likes, lines: v.lines, spoken: v.spoken || 0, tokens: v.tokens, spokeAt: v.spokeAt ?? null, chainLines: v.chainLines || 0 }));

function restoreVoices(voices, saved, { sameChain }) {
  for (const s of saved) {
    const v = voices.find((x) => x.id === s.id);
    if (v) Object.assign(v, { likes: s.likes, lines: s.lines, spoken: s.spoken, tokens: s.tokens, spokeAt: s.spokeAt ?? undefined, chainLines: sameChain ? s.chainLines || 0 : 0 });
  }
}

const trimLines = (voices) => {
  for (const c of voices) if (c.lines.length > LINES_KEPT) c.lines.splice(0, c.lines.length - LINES_KEPT);
};

// A reader's character as a voice of the story: one for each character, kept while it is in
// the story, so whose turn comes next works for it as for the friends.
function guestVoices(staying) {
  const kept = new Map();
  const voiceFor = (g) => {
    let v = kept.get(g.wallet);
    if (!v || v.name !== g.name) {
      v = { id: "guest", name: g.name, handle: g.name.toLowerCase(), color: "guest", likes: [], lines: [], tokens: 0, guest: g };
      kept.set(g.wallet, v);
      if (kept.size > GUEST_VOICES_MAX) for (const w of [...kept.keys()]) if (!staying(w)) kept.delete(w);
    }
    v.guest = g;
    return v;
  };
  return { voiceFor, all: () => [...kept.values()] };
}

module.exports = { castVoices, savedVoices, restoreVoices, trimLines, guestVoices };
