(() => {
  const PAGE = 25;

  const writer = (w) => ({ job: "writes", key: w.key, working: !w.out, written: w.written, late: w.late, wrong: w.wrong, out: w.out, cards: w.cards ?? 0 });
  const checker = (f) => ({ job: "checks", key: f.key, working: f.active, report: f });

  function rows(data) {
    const all = [...(data.writers ?? []).map(writer), ...data.list.map(checker)];
    return [...all.filter((r) => r.working), ...all.filter((r) => !r.working)];
  }

  function counters(data) {
    const writers = data.writers ?? [];
    const sum = (field) => writers.reduce((total, w) => total + (w[field] ?? 0), 0);
    return { operators: writers.length + data.count, cards: sum("cards"), answers: sum("written"), reports: data.reports };
  }

  function page(all, n) {
    const pages = Math.max(1, Math.ceil(all.length / PAGE));
    const at = Math.min(Math.max(1, n), pages);
    return { rows: all.slice((at - 1) * PAGE, at * PAGE), at, pages };
  }

  const api = { rows, counters, page, PAGE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.NeuronOperatorsList = api;
})();
