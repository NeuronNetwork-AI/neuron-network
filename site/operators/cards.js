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

  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const BASE = LOCAL ? "http://127.0.0.1:4174" : "";
  const SAYS = {
    invited: "Let in. Your machine takes work by itself now.",
    waiting: "Waiting. The team has your request and hasn't let the machine in yet. Leave it running.",
    unknown: "Not known. This address hasn't asked to join. Start the machine, and check that it can reach neuronnetwork.dev.",
  };

  async function checkStatus(key) {
    let res;
    try {
      res = await fetch(`${BASE}/feed/operators/status?key=${encodeURIComponent(key)}`, { cache: "no-store", signal: AbortSignal.timeout?.(10_000) });
    } catch {
      return "The check didn't get through. Try again in a moment.";
    }
    if (res.status === 400) return "That isn't a machine's address. It is the one the program prints on its first start.";
    if (res.status === 429) return "Too many checks. Try again in a few seconds.";
    if (!res.ok) return "Requests to join aren't being taken here right now.";
    try {
      return SAYS[(await res.json()).state] ?? "The check gave an answer this page doesn't know.";
    } catch {
      return "The check gave an answer this page doesn't know.";
    }
  }

  const form = $("[data-status]");
  if (form) {
    const answer = $("[data-status-answer]", form);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      answer.hidden = false;
      answer.textContent = "Checking…";
      answer.textContent = await checkStatus(form.elements.key.value.trim());
    });
  }

  const steps = (template) => template.content.textContent.trim().replace(/^ {8}/gm, "");

  document.addEventListener("operators:list", (e) => show(e.detail.writers ?? null));
  document.querySelectorAll("[data-copy-card]").forEach((b) => copyOnClick(b, b.parentElement.querySelector("code").textContent));
  document.querySelectorAll("[data-copy-agent]").forEach((b) => copyOnClick(b, steps($(`template[data-agent="${b.dataset.copyAgent}"]`))));
})();
