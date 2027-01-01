// Models: the language models the network runs, and how many lending machines host each. The
// terminal (apps/api/server.ts, apps/api/models/model-list.ts) lists every model live on the chain,
// named as the team's list names it when it does, with the node's count of machines that asked for
// work for each lately. Only a model the Terminal offers (`chat`) has a link to it there. On
// neuronnetwork.dev it's proxied at /feed/models, on your own computer it's
// `npm run api -- --keep-chain` with readers' terminals open (127.0.0.1:4174).
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const BASE = LOCAL ? "http://127.0.0.1:4174" : "";
  const EVERY_MS = 30_000;
  const ui = { note: $("[data-note]"), list: $("[data-list]"), counts: $("[data-counts]"), window: $("[data-window]") };

  const count = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

  /** What a model's card says about its machines. */
  function hosting(m) {
    if (m.hosts === null) return { text: "Machines not counted right now", kind: "unknown" };
    if (m.hosts === 0) return { text: "No machine hosts it now", kind: "none" };
    return { text: `${count(m.hosts, "machine")} host${m.hosts === 1 ? "s" : ""} it now`, kind: "some" };
  }

  function card(m) {
    const li = document.createElement("li");
    li.className = "card mod";
    const name = Object.assign(document.createElement("h2"), { className: "mod__name", textContent: m.name });
    const line = Object.assign(document.createElement("p"), { className: "mod__line", textContent: m.line });
    const h = hosting(m);
    const who = Object.assign(document.createElement("p"), { className: `mod__hosts is-${h.kind}`, textContent: h.text });
    const actions = Object.assign(document.createElement("div"), { className: "mod__actions" });
    const chat = Object.assign(document.createElement("a"), { className: "btn btn--primary", href: `../terminal/?model=${encodeURIComponent(m.id)}`, textContent: "Try it in the Terminal" });
    const use = Object.assign(document.createElement("a"), { className: "btn btn--secondary", href: "../docs/ask-a-model.html", textContent: "Use it in an app" });
    if (m.chat !== false) actions.append(chat);
    actions.append(use);
    li.append(name, line, who, actions);
    return li;
  }

  function say(text) {
    ui.note.hidden = false;
    ui.note.textContent = text;
  }

  function show(data) {
    const { models, window: secs } = data;
    if (secs) ui.window.textContent = String(Math.round(secs / 60));
    if (!models.length) {
      ui.list.hidden = true;
      ui.counts.hidden = true;
      return say("No model is running on the chain right now.");
    }
    ui.note.hidden = true;
    ui.counts.hidden = false;
    ui.counts.textContent = count(models.length, "model");
    ui.list.replaceChildren(...models.map(card));
    ui.list.hidden = false;
  }

  let shown = false;
  async function load() {
    let res;
    try {
      res = await fetch(`${BASE}/feed/models`, { cache: "no-store", signal: AbortSignal.timeout?.(10_000) });
    } catch {
      res = null;
    }
    if (res && res.ok) {
      try {
        show(await res.json());
        shown = true;
        return;
      } catch {
        res = null;
      }
    }
    if (shown) return;
    ui.counts.hidden = true;
    ui.list.hidden = true;
    if (res && res.status === 404) return say("The models aren't listed right now.");
    if (LOCAL) return say("Nothing answers at 127.0.0.1:4174. Start the terminal with readers' terminals open.");
    say("The list didn't load. This page tries again every half minute.");
  }

  load();
  setInterval(() => {
    if (!document.hidden) load();
  }, EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) load();
  });
})();
