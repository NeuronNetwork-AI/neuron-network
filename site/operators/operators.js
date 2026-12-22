// Operators: who runs a copy of the chain, and what each one last reported. An operator's node
// (`neuron-node follow`, rollup/node/src/follow.rs) runs every block again on their own computer,
// the model's answers as far as it can, and signs a report of the block it has reached. The terminal (llm/terminal.cjs,
// llm/operators.cjs) checks each signature, compares the report with its own block and keeps
// the public log; this page reads the list made from that log. On neuronnetwork.dev it's
// proxied at /feed/operators/list, on your own computer it's
// `npm run terminal -- --model smollm2-360m-instruct --keep-chain --operators` (127.0.0.1:4174).
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const BASE = LOCAL ? "http://127.0.0.1:4174" : "";
  const EVERY_MS = 60_000; // operators report every ten minutes: a minute is fresh enough

  const short = (s) => (s ? `${s.slice(0, 4)}…${s.slice(-4)}` : "");
  const fmt = (n) => Number(n).toLocaleString("en-US");
  const count = (n, word) => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;
  const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  const ui = {
    note: $("[data-note]"), counts: $("[data-counts]"), box: $("[data-table-box]"), rows: $("[data-rows]"),
    more: $("[data-more]"), logLink: $("[data-log-link]"), empty: $("[data-empty]"), hint: $("[data-hint]"),
    pager: $("[data-pager]"), pageAt: $("[data-page-at]"), prev: $("[data-prev]"), next: $("[data-next]"),
    info: $("[data-info]"), infoTitle: $("[data-info-title]"), infoJob: $("[data-info-job]"), infoKey: $("[data-info-key]"), infoFacts: $("[data-info-facts]"), infoClose: $("[data-info-close]"),
  };
  ui.logLink.href = `${BASE}/feed/operators`;
  // On your own computer the command follows the chain your terminal runs, which isn't chain 1
  // on Solana.
  if (LOCAL) document.querySelectorAll("[data-cmd]").forEach((c) => (c.textContent = c.textContent.replace("https://neuronnetwork.dev", BASE).replace(" --chain-id 1", "")));

  /** How long ago, in words. `ms` is measured on the server's clock, so a wrong clock here
   *  doesn't change it. */
  function ago(ms) {
    const min = Math.floor(ms / 60_000);
    if (min < 1) return "Just now";
    if (min < 60) return `${min} min ago`;
    const h = Math.floor(min / 60);
    if (h < 48) return `${h} h ago`;
    return `${Math.floor(h / 24)} days ago`;
  }

  function cell(label, ...children) {
    const td = document.createElement("td");
    td.dataset.label = label;
    td.append(...children);
    return td;
  }

  /** A result: a dot and the words, with the block it is about and a note on lines of their own. */
  function mark(text, kind, block, note = null) {
    const span = document.createElement("span");
    span.className = ["same", "differs", "joining", "reconnecting"].includes(kind) ? `res is-${kind}` : "res";
    const dot = document.createElement("i");
    dot.setAttribute("aria-hidden", "true");
    span.append(dot, text);
    if (block === undefined) return [span];
    const line = (text) => Object.assign(document.createElement("span"), { className: "res__at", textContent: text });
    return note ? [span, line(`at block ${fmt(block)}`), line(note)] : [span, line(`at block ${fmt(block)}`)];
  }

  function answersText(a) {
    if (!a) return null;
    if (a.mode === undefined) return a.checked ? "checked every answer" : "took answers as recorded";
    if (a.mode === "none") return "took answers as recorded";
    if (a.run === 0) return "checked no answers yet";
    if (a.run >= a.seen) return "checked every answer";
    return `checked 1 in ${fmt(Math.round(a.seen / a.run))} answers`;
  }

  const L = window.NeuronOperatorsList;
  const { result, oddText, recordedText, modelsText } = L;
  let models = []; // the chain's models by name (/feed/models), for the ones a checker takes as recorded
  const JOB = { writes: "Writes answers", checks: "Checks the chain" };
  const RECONNECTING = "Reconnecting after an update";

  function text(tag, className, content) {
    return Object.assign(document.createElement(tag), { className, textContent: content });
  }

  const cardsText = (n) => (n === 1 ? "1 GPU" : `${fmt(n)} GPUs`);

  function work(r) {
    if (r.pending) return [];
    if (r.job === "writes") return [text("span", "", `${fmt(r.written)} answers`), ...(r.cards ? [text("span", "res__at", cardsText(r.cards))] : [])];
    const lines = [answersText(r.report.answers), recordedText(r.report.answers, models)].filter(Boolean);
    return [text("span", "", `${fmt(r.report.checked)} blocks`), ...lines.map((line) => text("span", "res__at", line))];
  }

  function state(r) {
    if (r.pending) return mark("Pending", "joining");
    if (r.reconnecting) return mark("Reconnecting", "reconnecting");
    if (r.job === "writes") return r.out ? mark("Out after three wrong answers", "differs") : mark("Taking work", "same");
    const res = result(r.report);
    // Where the others have weighed in, the row says on which block and what they found.
    return r.report.verdict && r.report.verdict.kind !== "alone" ? mark(res.text, res.kind, res.block, res.note) : mark(res.text, res.kind);
  }

  function row(r) {
    const tr = document.createElement("tr");
    if (r.pending) tr.className = "is-joining";
    else if (!r.working) tr.className = "is-quiet";
    const open = Object.assign(text("button", "key", short(r.key)), { type: "button", title: `${r.key}: see its numbers` });
    open.addEventListener("click", () => info(r));
    const num = cell("Work", ...work(r));
    num.classList.add("num");
    tr.append(cell("Operator", open), cell("Job", JOB[r.job]), num, cell("Status", ...state(r)));
    tr.addEventListener("click", (e) => {
      if (!e.target.closest("button")) info(r);
    });
    return tr;
  }

  function facts(r) {
    if (r.pending) return [["Status", "Pending"], ...(r.pending.since ? [["Since", day(r.pending.since)]] : [])];
    if (r.job === "writes") return [...(r.cards ? [["GPUs", `${fmt(r.cards)}, as the machine says`]] : []), ["Answers written", fmt(r.written)], ["Late", fmt(r.late)], ["Wrong", fmt(r.wrong)], ["Status", r.reconnecting ? RECONNECTING : r.out ? "Out after three wrong answers" : "Taking work"]];
    const f = r.report;
    const res = result(f);
    return [
      ...(r.reconnecting ? [["Status", RECONNECTING]] : []),
      ["Reporting since", day(f.first)],
      ["Last report", ago(shownAt - Date.parse(f.last))],
      ["Blocks run again", fmt(f.checked)],
      ...(answersText(f.answers) ? [["Answers", answersText(f.answers)]] : []),
      ...(modelsText(f.answers, models) ? [["Models", modelsText(f.answers, models)]] : []),
      ["Its result", `${res.text} at block ${fmt(res.block)}${res.note ? ` (${res.note})` : ""}`],
      ...(oddText(f) ? [["Odd one out", oddText(f)]] : []),
      ["Solana", f.solana === null ? "Not compared" : `Matches at block ${fmt(f.solana)}`],
    ];
  }

  function info(r) {
    ui.infoTitle.textContent = short(r.key);
    ui.infoJob.textContent = JOB[r.job];
    ui.infoKey.textContent = r.key;
    ui.infoFacts.replaceChildren(...facts(r).flatMap(([k, v]) => [text("dt", "", k), text("dd", "", v)]));
    ui.info.showModal();
  }

  function say(parts) {
    ui.note.hidden = false;
    ui.note.replaceChildren(...[].concat(parts));
  }

  let all = [];
  let at = 1;
  let shownAt = Date.now();

  function draw() {
    const p = L.page(all, at);
    at = p.at;
    ui.rows.replaceChildren(...p.rows.map(row));
    ui.pager.hidden = p.pages === 1;
    ui.pageAt.textContent = `Page ${p.at} of ${p.pages}`;
    ui.prev.disabled = p.at === 1;
    ui.next.disabled = p.at === p.pages;
  }

  function show(data) {
    shownAt = Date.parse(data.at);
    const c = L.counters(data);
    ui.counts.hidden = false;
    const joining = c.joining ? ` · ${fmt(c.joining)} pending` : "";
    ui.counts.textContent = `${count(c.operators, "operator")}${joining} · ${count(c.answers, "answer")} written · ${count(c.reports, "report")}`;
    all = L.rows(data);
    ui.hint.hidden = !all.length;
    if (!all.length) {
      ui.box.hidden = true;
      ui.pager.hidden = true;
      ui.more.hidden = true;
      ui.empty.hidden = false;
      ui.note.hidden = true;
      return;
    }
    ui.empty.hidden = true;
    ui.note.hidden = true;
    ui.box.classList.remove("is-waiting");
    ui.box.hidden = false;
    draw();
    ui.more.hidden = data.count <= data.list.length;
    if (!ui.more.hidden) ui.more.textContent = `The list holds ${fmt(data.list.length)} of the ${fmt(data.count)} that check the chain. The log has them all.`;
  }

  ui.prev.addEventListener("click", () => {
    at -= 1;
    draw();
  });
  ui.next.addEventListener("click", () => {
    at += 1;
    draw();
  });
  ui.infoClose.addEventListener("click", () => ui.info.close());
  ui.info.addEventListener("click", (e) => {
    if (e.target === ui.info) ui.info.close();
  });

  /** The chain's models, or none while they can't be had: a checker's models then show by address. */
  async function named() {
    try {
      const res = await fetch(`${BASE}/feed/models`, { signal: AbortSignal.timeout?.(10_000) });
      return res.ok ? ((await res.json()).models || []).filter((m) => m.address && m.name) : [];
    } catch {
      return [];
    }
  }

  let shown = false;
  async function load() {
    let res;
    try {
      res = await fetch(`${BASE}/feed/operators/list`, { cache: "no-store", signal: AbortSignal.timeout?.(10_000) });
    } catch {
      res = null;
    }
    if (res && res.ok) {
      try {
        const data = await res.json();
        // The names are fetched only once a checker names a model, and kept once had.
        if (!models.length && data.list.some((f) => f.answers && f.answers.recorded && f.answers.recorded.length)) models = await named();
        show(data);
        shown = true;
        return;
      } catch {
        res = null;
      }
    }
    // The list on the page stays while a refresh fails; it says how old each report is.
    if (shown) return;
    ui.counts.hidden = true;
    ui.box.hidden = true;
    if (res && res.status === 404) return say("Reports aren't being collected right now.");
    if (LOCAL) return say(["Nothing answers at 127.0.0.1:4174. Start it with ", Object.assign(document.createElement("code"), { textContent: "npm run terminal -- --model smollm2-360m-instruct --keep-chain --operators" }), "."]);
    const again = Object.assign(document.createElement("button"), { type: "button", className: "again", textContent: "Try again" });
    again.addEventListener("click", () => {
      say(Object.assign(document.createElement("span"), { className: "wait", textContent: "Loading the list…" }));
      load();
    });
    say(["The list didn't load. This page tries again every minute. ", again]);
  }

  load();
  setInterval(() => {
    if (!document.hidden) load();
  }, EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) load();
  });

  const manual = $("#manual");
  const openManual = () => {
    if (location.hash === "#manual") manual.open = true;
  };
  openManual();
  window.addEventListener("hashchange", openManual);
})();
