(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const fmt = (n) => Number(n).toLocaleString("en-US");
  const short = (s) => `${s.slice(0, 4)}…${s.slice(-4)}`;
  const ui = { box: $("[data-cards]"), rows: $("[data-card-rows]"), counts: $("[data-cards-counts]") };

  function cell(label, text, numeric = false) {
    const td = Object.assign(document.createElement("td"), { textContent: text });
    td.dataset.label = label;
    if (numeric) td.classList.add("num");
    return td;
  }

  function keyCell(key) {
    const td = cell("Operator", "");
    td.append(Object.assign(document.createElement("span"), { className: "key", textContent: short(key), title: key }));
    return td;
  }

  function statusCell(w) {
    const td = cell("Status", "");
    const mark = Object.assign(document.createElement("span"), { className: `res ${w.out ? "is-differs" : "is-same"}` });
    const dot = document.createElement("i");
    dot.setAttribute("aria-hidden", "true");
    mark.append(dot, w.out ? "Out after three wrong answers" : "Taking work");
    td.append(mark);
    return td;
  }

  function row(w) {
    const tr = document.createElement("tr");
    if (w.out) tr.className = "is-quiet";
    tr.append(keyCell(w.key), cell("Answers written", fmt(w.written), true), cell("Late", fmt(w.late), true), cell("Wrong", fmt(w.wrong), true), statusCell(w));
    return tr;
  }

  function show(writers) {
    ui.box.hidden = writers === null;
    if (writers === null) return;
    const written = writers.reduce((sum, w) => sum + w.written, 0);
    ui.counts.textContent = `${fmt(writers.length)} invited · ${fmt(written)} answers written`;
    ui.rows.replaceChildren(...writers.map(row));
  }

  function copyOnClick(button, text) {
    const target = button.querySelector("span") ?? button;
    const label = target.textContent;
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        target.textContent = "Copied";
      } catch {
        target.textContent = "Select and copy";
      }
      setTimeout(() => (target.textContent = label), 1500);
    });
  }

  const steps = (template) => template.content.textContent.trim().replace(/^ {8}/gm, "");

  document.addEventListener("operators:list", (e) => show(e.detail.writers ?? null));
  document.querySelectorAll("[data-copy-card]").forEach((b) => copyOnClick(b, b.parentElement.querySelector("code").textContent));
  document.querySelectorAll("[data-copy-agent]").forEach((b) => copyOnClick(b, steps($(`template[data-agent="${b.dataset.copyAgent}"]`))));
})();
