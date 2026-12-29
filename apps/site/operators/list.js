(() => {
  const PAGE = 25;

  // A machine that was working before the server restarted and hasn't come back yet is
  // `reconnecting` (apps/api/operators/reconnecting.ts): it stays with the working ones.
  const writer = (w) => ({ job: "writes", key: w.key, working: !w.out, written: w.written, late: w.late, wrong: w.wrong, out: w.out, cards: w.cards ?? 0, cardBytes: w.cardBytes ?? 0, shared: w.shared === true, reconnecting: Boolean(w.reconnecting) });
  const checker = (f) => ({ job: "checks", key: f.key, working: f.active || Boolean(f.reconnecting), report: f, reconnecting: Boolean(f.reconnecting) });
  const joiner = (p) => ({ job: p.job, key: p.key, working: false, pending: p });
  const fmt = (n) => Number(n).toLocaleString("en-US");
  const count = (n, word) => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;

  const FAULTS = new Map([
    ["model-file", "it can't read the model's file"],
    ["model-refused", "the model's file doesn't load"],
    ["no-card", "no card could start the model"],
    ["engine", "the model stopped with an error"],
  ]);
  const OTHER_FAULT = "something is wrong on that machine";

  function result(f) {
    const v = f.verdict;
    if (v && v.kind === "odd") return { text: "Odd one out", kind: "differs", block: v.slot, note: `${count(v.agree, "other node")} got ours` };
    if (v && v.kind === "shared") return { text: "Says it differs", kind: "differs", block: v.slot, note: "other nodes say so too" };
    if (f.disagrees !== null) return { text: "Says it differs", kind: "differs", block: f.disagrees, note: "not confirmed" };
    if (f.agrees === false) return { text: "Not the same as ours", kind: "differs", block: f.slot, note: "not confirmed" };
    if (f.fault) return { text: "Can't check here", kind: "unable", block: f.fault.slot, note: FAULTS.get(f.fault.reason) ?? OTHER_FAULT };
    if (f.agrees === true) return { text: "Same as ours", kind: "same", block: f.slot };
    return { text: "Not compared", kind: "none", block: f.slot };
  }

  /** The blocks where a checking node was the odd one out, for its info box, or null. */
  function oddText(f) {
    if (!f.odd || !f.odd.at.length) return null;
    return `At ${f.odd.at.length === 1 ? "block" : "blocks"} ${f.odd.at.map(fmt).join(", ")}. A node is taken off the list at ${count(f.odd.after, "block")}.`;
  }

  const short = (s) => `${s.slice(0, 4)}…${s.slice(-4)}`;
  const and = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

  /** The models whose answers a checking node takes as recorded, for want of room to run them
   *  (`answers.recorded`, report version 4), by their names in `models` (/feed/models), or their
   *  shortened addresses where a name isn't known. Null when it names none. */
  function recordedText(answers, models) {
    const recorded = (answers && answers.recorded) || [];
    if (!recorded.length) return null;
    const name = (address) => (models.find((m) => m.address === address) || {}).name || short(address);
    return `takes ${and(recorded.map(name))} answers as recorded`;
  }

  /** recordedText, led by the models of `models` the node does run again and followed by how many
   *  answers it took as recorded (`answers.taken`, counted apart from the share it checked), for
   *  its info box. */
  function modelsText(answers, models) {
    const taken = (answers && answers.taken) || 0;
    const took = recordedText(answers, models);
    if (!took) return taken ? `took ${count(taken, "answer")} as recorded before, for want of memory` : null;
    const checks = models.filter((m) => m.address && !answers.recorded.includes(m.address)).map((m) => m.name);
    const said = checks.length ? `checks ${and(checks)} answers, ${took}` : took;
    return taken ? `${said} (${count(taken, "answer")} so far)` : said;
  }

  const GB = 2 ** 30;
  const memoryText = (r) => (r.cardBytes ? ` (${fmt(Math.round(r.cardBytes / GB))} GB${r.shared ? " shared" : ""})` : "");
  const cardsText = (r) => `${r.cards === 1 ? "1 GPU" : `${fmt(r.cards)} GPUs`}${memoryText(r)}`;
  const cardsFact = (r) => `${fmt(r.cards)}${memoryText(r)}, as the machine says`;

  function rows(data) {
    const all = [...(data.writers ?? []).map(writer), ...data.list.map(checker)];
    const joining = (data.pending ?? []).map(joiner);
    return [...all.filter((r) => r.working), ...joining, ...all.filter((r) => !r.working)];
  }

  function counters(data) {
    const writers = data.writers ?? [];
    const sum = (field) => writers.reduce((total, w) => total + (w[field] ?? 0), 0);
    return { operators: writers.length + data.count, joining: (data.pending ?? []).length, answers: sum("written"), reports: data.reports };
  }

  function page(all, n) {
    const pages = Math.max(1, Math.ceil(all.length / PAGE));
    const at = Math.min(Math.max(1, n), pages);
    return { rows: all.slice((at - 1) * PAGE, at * PAGE), at, pages };
  }

  const api = { rows, counters, page, result, oddText, recordedText, modelsText, cardsText, cardsFact, PAGE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.NeuronOperatorsList = api;
})();
