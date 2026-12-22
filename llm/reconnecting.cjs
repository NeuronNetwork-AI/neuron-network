"use strict";
// Which machines on the Operators list show "Reconnecting": the ones that were working just
// before this server last started and haven't come back since. A restart (an update, say)
// drops every machine's connection at once, and without this the list would show them all as
// stopped while they find their way back.
const fs = require("node:fs");

const MINUTE = 60_000;

// A writer asks for work every few seconds, so one that asked in the five minutes before the
// start was writing. A checker reports every ten minutes: one that reported within that, with
// two minutes to spare, was checking, and its next report is due by the same time.
const JOBS = {
  write: { workingWithin: 5 * MINUTE, nextBy: 0 },
  check: { workingWithin: 12 * MINUTE, nextBy: 12 * MINUTE },
};

// How long after the start any machine that was working may show it.
const GRACE = 2 * MINUTE;

/** Whether a machine that last checked in at `last` (ms, or null for never) is shown as
 *  reconnecting at `now`, after the server started at `startedAt`. A checker shows it until its
 *  next report is due or the grace ends, whichever is later; a writer until the grace ends. */
function reconnecting({ job, startedAt, now, last }) {
  const rule = JOBS[job];
  if (!rule) throw new Error(`no job called ${job}`);
  if (!Number.isFinite(last) || last >= startedAt) return false;
  if (startedAt - last > rule.workingWithin) return false;
  return now < Math.max(startedAt + GRACE, last + rule.nextBy);
}

/** The Operators list with `reconnecting` on each checker and writer. `lastAsked(key)` is when a
 *  writer last asked for work. A writer that is out (too many wrong answers) never shows it. */
function withReconnecting({ checked, writers, pending }, { startedAt, now, lastAsked }) {
  const back = (job, last) => reconnecting({ job, startedAt, now, last });
  return {
    ...checked,
    list: checked.list.map((c) => ({ ...c, reconnecting: back("check", Date.parse(c.last)) })),
    writers: writers && writers.map((w) => ({ ...w, reconnecting: !w.out && back("write", lastAsked(w.key)) })),
    pending,
  };
}

/** When each writer last asked for work, kept in a file so a restart still knows. Saved at most
 *  once a minute while writers ask, and once more as the server stops. */
class LastAsked {
  constructor(file, { every = MINUTE, log = console.error } = {}) {
    this.file = file;
    this.every = every;
    this.log = log;
    this.at = new Map(Object.entries(this.read()));
    this.changed = false;
    this.savedAt = 0;
  }

  read() {
    try {
      const kept = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (!kept || typeof kept !== "object" || Array.isArray(kept)) throw new Error("it isn't a list of keys and times");
      return Object.fromEntries(Object.entries(kept).filter(([, at]) => Number.isFinite(at)));
    } catch (e) {
      if (e.code !== "ENOENT") this.log(`${this.file} can't be read (${e.message}): no writer shows as reconnecting`);
      return {};
    }
  }

  note(key, at) {
    this.at.set(key, at);
    this.changed = true;
    if (at - this.savedAt >= this.every) this.save(at);
  }

  last(key) {
    return this.at.has(key) ? this.at.get(key) : null;
  }

  save(at = Date.now()) {
    if (!this.changed) return;
    const next = `${this.file}.next`;
    try {
      fs.writeFileSync(next, JSON.stringify(Object.fromEntries(this.at)));
      fs.renameSync(next, this.file);
      this.changed = false;
      this.savedAt = at;
    } catch (e) {
      this.log(`${this.file} couldn't be saved (${e.message})`);
    }
  }
}

module.exports = { reconnecting, withReconnecting, LastAsked, GRACE };
