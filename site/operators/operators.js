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
    more: $("[data-more]"), logLink: $("[data-log-link]"), cmd: $("[data-cmd]"), copy: $("[data-copy]"),
  };
  ui.logLink.href = `${BASE}/feed/operators`;
  // On your own computer the command follows the chain your terminal runs, which isn't chain 1
  // on Solana.
  if (LOCAL) ui.cmd.textContent = ui.cmd.textContent.replace("https://neuronnetwork.dev", BASE).replace(" --chain-id 1", "");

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

  /** What an operator's last report came to: the words, which way it went, and the block.
   *  Nothing checks a result that differs (a key can send one on purpose): it is the
   *  operator's word, and says so. */
  function result(f) {
    if (f.disagrees !== null) return { text: "Says it differs", kind: "differs", block: f.disagrees, claim: true };
    if (f.agrees === false) return { text: "Not the same as ours", kind: "differs", block: f.slot, claim: true };
    if (f.agrees === true) return { text: "Same as ours", kind: "same", block: f.slot };
    return { text: "Not compared", kind: "none", block: f.slot };
  }

  function cell(label, ...children) {
    const td = document.createElement("td");
    td.dataset.label = label;
    td.append(...children);
    return td;
  }

  /** A result: a dot and the words, with the block it is about on a line of its own. */
  function mark(text, kind, block, claim = false) {
    const span = document.createElement("span");
    span.className = `res${kind === "same" ? " is-same" : kind === "differs" ? " is-differs" : ""}`;
    const dot = document.createElement("i");
    dot.setAttribute("aria-hidden", "true");
    span.append(dot, text);
    if (block === undefined) return [span];
    const line = (text) => Object.assign(document.createElement("span"), { className: "res__at", textContent: text });
    return claim ? [span, line(`at block ${fmt(block)}`), line("not confirmed")] : [span, line(`at block ${fmt(block)}`)];
  }

  function answersText(a) {
    if (!a) return null;
    if (a.mode === undefined) return a.checked ? "checked every answer" : "took answers as recorded";
    if (a.mode === "none") return "took answers as recorded";
    if (a.run === 0) return "checked no answers yet";
    if (a.run >= a.seen) return "checked every answer";
    return `checked 1 in ${fmt(Math.round(a.seen / a.run))} answers`;
  }

  function row(f, now) {
    const tr = document.createElement("tr");
    if (!f.active) tr.className = "is-quiet";
    const key = Object.assign(document.createElement("span"), { className: "key", textContent: short(f.key), title: f.key });
    const first = Object.assign(document.createElement("span"), { className: "when", textContent: day(f.first) });
    const last = Object.assign(document.createElement("time"), { className: "when", dateTime: f.last, textContent: ago(now - Date.parse(f.last)), title: new Date(f.last).toLocaleString("en-US") });
    const said = answersText(f.answers);
    const blocks = cell("Blocks run again", fmt(f.checked), ...(said ? [Object.assign(document.createElement("span"), { className: "res__at", textContent: said })] : []));
    blocks.classList.add("num");
    const r = result(f);
    const solana = f.solana === null ? mark("Not compared", "none") : mark("Matches", "same", f.solana);
    tr.append(cell("Operator", key), cell("Reporting since", first), cell("Last report", last), blocks, cell("Its result", ...mark(r.text, r.kind, r.block, r.claim)), cell("Solana", ...solana));
    return tr;
  }

  function say(parts) {
    ui.note.hidden = false;
    ui.note.replaceChildren(...[].concat(parts));
  }

  function show(data) {
    document.dispatchEvent(new CustomEvent("operators:list", { detail: data }));
    const now = Date.parse(data.at);
    ui.counts.hidden = false;
    ui.counts.textContent = `${count(data.count, "operator")} · ${fmt(data.active)} reporting now · ${count(data.reports, "report")}`;
    if (!data.list.length) {
      ui.box.hidden = true;
      ui.more.hidden = true;
      return say("No operator is listed yet. A new one shows up here after three reports that match our blocks.");
    }
    ui.note.hidden = true;
    ui.box.classList.remove("is-waiting");
    ui.note.textContent = "";
    ui.rows.replaceChildren(...data.list.map((f) => row(f, now)));
    ui.box.hidden = false;
    ui.more.hidden = data.count <= data.list.length;
    if (!ui.more.hidden) ui.more.textContent = `Showing ${fmt(data.list.length)} of ${fmt(data.count)}. The log has them all.`;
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
        show(await res.json());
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

  ui.copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(ui.cmd.textContent);
      ui.copy.textContent = "Copied";
    } catch {
      ui.copy.textContent = "Select and copy";
    }
    setTimeout(() => (ui.copy.textContent = "Copy"), 1500);
  });
})();
