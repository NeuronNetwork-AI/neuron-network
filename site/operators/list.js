(() => {
  const PAGE = 25;

  const writer = (w) => ({ job: "writes", key: w.key, working: !w.out, written: w.written, late: w.late, wrong: w.wrong, out: w.out, cards: w.cards ?? 0 });
  const checker = (f) => ({ job: "checks", key: f.key, working: f.active, report: f });
  const joiner = (p) => ({ job: p.job, key: p.key, working: false, pending: p });
  const fmt = (n) => Number(n).toLocaleString("en-US");
  const count = (n, word) => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;

  /** What a checking node's last report came to: the words, which way it went, the block, and
   *  what the other listed nodes make of a block it says differs (`verdict`, llm/operators.cjs).
   *  Nothing checks a result that differs by itself (a key can send one on purpose): alone it is
   *  the node's word, and says so. */
  function result(f) {
    const v = f.verdict;
    if (v && v.kind === "odd") return { text: "Odd one out", kind: "differs", block: v.slot, note: `${count(v.agree, "other node")} got ours` };
    if (v && v.kind === "shared") return { text: "Says it differs", kind: "differs", block: v.slot, note: "other nodes say so too" };
    if (f.disagrees !== null) return { text: "Says it differs", kind: "differs", block: f.disagrees, note: "not confirmed" };
    if (f.agrees === false) return { text: "Not the same as ours", kind: "differs", block: f.slot, note: "not confirmed" };
    if (f.agrees === true) return { text: "Same as ours", kind: "same", block: f.slot };
    return { text: "Not compared", kind: "none", block: f.slot };
  }

  /** The blocks where a checking node was the odd one out, for its info box, or null. */
  function oddText(f) {
    if (!f.odd || !f.odd.at.length) return null;
    return `At ${f.odd.at.length === 1 ? "block" : "blocks"} ${f.odd.at.map(fmt).join(", ")}. A node is taken off the list at ${count(f.odd.after, "block")}.`;
  }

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

  const api = { rows, counters, page, result, oddText, PAGE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.NeuronOperatorsList = api;
})();
