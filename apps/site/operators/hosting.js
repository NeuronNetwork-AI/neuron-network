(() => {
  const dollars = (v) => `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
  const when = (iso) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;

  function command(base, picked) {
    return picked.length === 0 ? base : `${base} --models ${picked.join(",")}`;
  }

  function minimum(rule, now) {
    if (!rule.minUsd) return "Any amount counts.";
    const keep = `${dollars(rule.minUsd)} of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.`;
    if (!rule.minFrom || Date.parse(rule.minFrom) <= now) return `Hold ${keep}`;
    return `From ${when(rule.minFrom)}, hold ${keep} Until then any amount counts.`;
  }

  function size(bytes) {
    return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  }

  const api = { command, minimum, size };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }

  const $ = (s, r = document) => r.querySelector(s);
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const BASE = LOCAL ? "http://127.0.0.1:4174" : "";
  const ui = { pick: $("[data-pick]"), list: $("[data-pick-list]"), note: $("[data-pick-note]"), min: $("[data-mine-min]") };
  const writes = [...document.querySelectorAll("[data-write]")];
  for (const w of writes) w.dataset.base = w.textContent;

  const get = async (path) => {
    const r = await fetch(`${BASE}${path}`, { cache: "no-store", signal: AbortSignal.timeout?.(10_000) });
    if (!r.ok) throw new Error(`${path} answered ${r.status}`);
    return r.json();
  };
  const boxes = () => [...ui.list.querySelectorAll("input")];

  function write() {
    const picked = boxes().filter((b) => b.checked).map((b) => b.value);
    for (const w of writes) w.textContent = command(w.dataset.base, picked);
  }

  function changed(e) {
    if (!boxes().some((b) => b.checked)) {
      e.target.checked = true;
      ui.note.textContent = "A machine hosts at least one model.";
      return;
    }
    ui.note.textContent = "";
    write();
  }

  function option(m) {
    const label = document.createElement("label");
    const box = Object.assign(document.createElement("input"), { type: "checkbox", value: m.address, checked: true });
    box.addEventListener("change", changed);
    label.append(box, Object.assign(document.createElement("span"), { className: "pick__name", textContent: m.name }));
    if (Number.isFinite(m.bytes)) label.append(Object.assign(document.createElement("span"), { className: "pick__size", textContent: `${size(m.bytes)} download` }));
    return label;
  }

  async function models() {
    let data;
    try {
      data = await get("/feed/models");
    } catch {
      return;
    }
    const hosted = (data.models || []).filter((m) => m.address);
    ui.list.replaceChildren(...hosted.map(option));
    ui.pick.hidden = hosted.length < 2;
    write();
  }

  async function rule() {
    try {
      const held = ((await get("/feed/chat")).models || []).find((m) => m.holders);
      if (held) ui.min.textContent = minimum(held, Date.now());
    } catch {
      return;
    }
  }

  if (ui.pick && writes.length) models();
  if (ui.min) rule();
})();
