"use strict";

const { Picks, PickError } = require("./picks.cjs");

const STORY_LINE_BYTES = 2048;

function openPicks({ log, logged, story, cast, chain, saved, onTaken }) {
  const picks = new Picks({ cast, chain });
  story((entry, hash) => picks.addLine(entry, hash), picks.limits.window * STORY_LINE_BYTES);
  logged((entry) => picks.addLogged(entry));
  picks.restore(saved);
  return {
    deal: (body, client) => picks.deal(body, client),
    prepare: (body) => ({ sign: picks.prepare(body) }),
    submit: (body) => {
      // Counted only once they're in the log: the log is what the picks are.
      const sheet = picks.submit(body);
      if (!log.add({ type: "picks", ...sheet })) throw new PickError("down", "Your picks couldn't be saved just now. Send them again in a minute.", { status: 503 });
      picks.taken(sheet);
      onTaken(sheet.wallet, sheet.lines);
      return { ok: true, id: sheet.id, ...picks.info() };
    },
    addLine: (entry, hash) => picks.addLine(entry, hash),
    reset: (nextChain) => picks.reset(nextChain),
    info: () => picks.info(),
    record: () => log.info(),
    toJSON: () => picks.toJSON(),
  };
}

module.exports = { openPicks };
