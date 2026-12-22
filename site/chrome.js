// Site header and footer for every page except the landing page, which carries the same
// markup inline so it paints without JavaScript (keep the two in step: index.html <header
// class="nav"> and <footer class="foot">). One definition here means the docs, explorer and
// architecture pages can't drift apart (Jakob's law: the same navigation everywhere).
//
// Usage, with paths relative to the site root:
//   <div class="site-header" data-site-header data-root="../" data-current="docs" data-section="Docs"></div>
//   <div data-site-footer data-root="../"></div>
//   <script src="../chrome.js"></script>   (before any script that looks for .nav)
//
// The header ends on the Connect button: a reader's wallet, and the way to their profile.
// ../wallet.js runs it; a page that doesn't load that script itself gets it from here.
// "Updating, back in a moment": a small line every page shows while the server restarts. The
// site holds a request through a restart for up to a minute (deploy/site/Caddyfile), so a call to
// the server (/feed, /rpc or /sync) that takes more than four seconds, or that answers 503 with
// {"error":"down"} once the minute is up, shows it. It goes once a call answers normally, or a
// minute after the last sign of a restart when the page asks nothing more. A POST to /feed or
// /sync can take long on its own (an answer being written, a wallet signing in), so only its 503
// counts. Pages make their calls as before: fetch is only watched.
(() => {
  const SLOW_MS = 4000;
  const HOLD_MS = 60_000;
  const TEXT = "Updating, back in a moment";
  const start = { slow: 0, troubleAt: null };

  /** Whether a call is to the server, and whether its taking long is a sign of a restart, or
   *  null for a call to anywhere else. */
  function watched(url, method, here) {
    let u;
    try {
      u = new URL(url, here);
    } catch {
      return null;
    }
    const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (u.origin !== new URL(here).origin && !local) return null;
    if (!/^\/(feed|rpc|sync)(\/|$)/.test(u.pathname)) return null;
    return { timed: method === "GET" || (method === "POST" && /^\/rpc(\/|$)/.test(u.pathname)) };
  }

  /** What an answer says: "down" while the server restarts, "ok" for anything else it answers. */
  const outcome = (status, body) => (status === 503 && body && body.error === "down" ? "down" : "ok");

  /** The state after a call passes four seconds ({ type: "slow" }) or ends ({ type: "done",
   *  wasSlow, outcome: "ok" | "down" | "failed", at }). A call that fails quickly (no network)
   *  says nothing about the server. */
  function next(state, e) {
    if (e.type === "slow") return { ...state, slow: state.slow + 1 };
    const slow = state.slow - (e.wasSlow ? 1 : 0);
    if (e.outcome === "ok") return { slow, troubleAt: null };
    if (e.outcome === "down" || e.wasSlow) return { slow, troubleAt: e.at };
    return { ...state, slow };
  }

  const showing = (state, now) => state.slow > 0 || (state.troubleAt !== null && now - state.troubleAt < HOLD_MS);

  const api = { watched, outcome, next, showing, start, SLOW_MS, HOLD_MS, TEXT };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }

  let state = start;
  let line = null;
  let recheck = null;
  const render = () => {
    if (!line) {
      if (!document.body) return;
      line = Object.assign(document.createElement("div"), { className: "updating" });
      line.setAttribute("role", "status");
      document.body.append(line);
    }
    const on = showing(state, Date.now());
    line.classList.toggle("is-on", on);
    line.textContent = on ? TEXT : "";
    clearTimeout(recheck);
    if (on && state.slow === 0) recheck = setTimeout(render, state.troubleAt + HOLD_MS - Date.now());
  };
  const send = (e) => {
    state = next(state, e);
    render();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render);
  else render();

  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const request = typeof Request !== "undefined" && input instanceof Request ? input : null;
    const method = ((init && init.method) || (request ? request.method : "GET")).toUpperCase();
    const is = watched(request ? request.url : String(input), method, location.href);
    if (!is) return real(input, init);
    let wasSlow = false;
    const timer = is.timed ? setTimeout(() => { wasSlow = true; send({ type: "slow" }); }, SLOW_MS) : null;
    const done = (said) => {
      clearTimeout(timer);
      send({ type: "done", wasSlow, outcome: said, at: Date.now() });
    };
    return real(input, init).then(
      (res) => {
        if (res.status === 503) res.clone().json().then((body) => done(outcome(503, body)), () => done("ok"));
        else done("ok");
        return res;
      },
      (err) => {
        done("failed");
        throw err;
      },
    );
  };
})();

(() => {
  if (typeof document === "undefined") return;
  const head = document.querySelector("[data-site-header]");
  const foot = document.querySelector("[data-site-footer]");
  const root = (head || foot)?.dataset.root ?? "";
  // Clean URLs: the homepage is "./" (or "../", "/"), never index.html.
  const home = root || "./";

  // Order of importance, the one action (Connect) last (serial position); six links (Hick's law).
  // The order is the user's (2026-12-16): the live story, a reader's own terminal (terminal/),
  // where they talk to the model themselves, the explorer, the operators (operators/), the people
  // who run a node of the chain, then the wallet check-up (checkup/) and the docs. The pages that
  // explain, How it works (architecture/) and the Roadmap (roadmap/), sit in the docs' own menu
  // and the footer, and light up Docs here; the proof stays on the landing page (#proof).
  const LINKS = [
    ["story", "Live story", "story/"],
    ["terminal", "Terminal", "terminal/"],
    ["models", "Models", "models/"],
    ["explorer", "Explorer", "explorer/"],
    ["operators", "Operators", "operators/"],
    ["checkup", "Check-up", "checkup/"],
    ["docs", "Docs", "docs/"],
  ];
  const FOOT_LINKS = [
    ["Live story", "story/"],
    // A reader's own terminal: they talk to the model in a conversation of their own.
    ["Terminal", "terminal/"],
    // The models the network runs, and how many lending machines host each.
    ["Models", "models/"],
    ["Explorer", "explorer/"],
    // The people who run a node of the chain, and what each one last reported.
    ["Operators", "operators/"],
    // A Solana wallet checked for fake lookalike addresses and open permissions.
    ["Check-up", "checkup/"],
    ["Docs", "docs/"],
    // The architecture page, also first in the docs' own menu with the Roadmap (one more link
    // here and the footer no longer fits on one line).
    ["How it works", "architecture/"],
    // Third-party notices: SmolLM2 (Apache-2.0), the Llama 2 tokenizer (stories15M) and the MIT model weights.
    ["Notices", "licenses/NOTICE.txt"],
    ["X", "https://x.com/NeuronNetworkAI"],
  ];
  // NEURON's contract address (the user, 2026-12-16), in every footer so a reader or an AI
  // agent can tell it from the coins that copy the name, with a link to the About page (what
  // runs where, and every official link). index.html carries it inline too.
  const CA = "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump";
  const mark = `<img class="brand__mark" src="${root}brand/neuron-mark.png" width="215" height="202" alt="">`;
  // The wallet this reader last connected here, so the button shows it from the first paint
  // while wallet.js connects to it again (same key and same check as wallet.js).
  let was = "";
  try { was = localStorage.getItem("neuron.wallet.address") || ""; } catch (_) {}
  const mine = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(was) ? `${was.slice(0, 4)}…${was.slice(-4)}` : "";

  if (head) {
    const current = head.dataset.current || "";
    const section = head.dataset.section;
    head.outerHTML = `
      <a class="skip" href="#main">Skip to content</a>
      <header class="nav" data-nav>
        <div class="wrap nav__in">
          <a class="brand" href="${home}" aria-label="Neuron Network${section ? ` ${section}` : ""}, home page">${mark}<span>Neuron Network</span>${section ? ` <span class="brand__sub">${section}</span>` : ""}</a>
          <button class="nav__toggle" type="button" aria-expanded="false" aria-controls="menu" data-nav-toggle>
            <span class="sr-only">Menu</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <nav class="nav__menu" id="menu" aria-label="Main" data-nav-menu>
            ${LINKS.map(([key, label, href]) => `<a href="${root}${href}"${key === current ? ' aria-current="page"' : ""}>${label}</a>`).join("\n            ")}
            <div class="nav__wallet" data-nav-wallet>
              <a class="btn btn--outline btn--small" href="${root}profile/" data-nav-connect>${mine || "Connect"}</a>
              <div class="nav__pop" data-nav-pop aria-live="polite" hidden></div>
            </div>
          </nav>
        </div>
      </header>`;
  }

  if (foot) {
    foot.outerHTML = `
      <footer class="foot">
        <div class="wrap foot__in">
          <a class="brand brand--small" href="${home}">${mark}Neuron Network</a>
          <nav class="foot__links" aria-label="Footer">
            ${FOOT_LINKS.map(([label, href]) => href.startsWith("https://")
              ? `<a href="${href}" rel="me noopener" aria-label="Neuron Network on ${label}">${label}</a>`
              : `<a href="${root}${href}">${label}</a>`).join("\n            ")}
          </nav>
          <p>&copy; ${new Date().getFullYear()} Neuron Network · In development</p>
          <p class="foot__ca">NEURON contract address <code>${CA}</code> <button type="button" class="copy" data-ca="${CA}">Copy</button> <a href="${root}about/">Official links</a></p>
        </div>
      </footer>`;
  }

  // Copy buttons for the contract address (footer, and the About page). home.js does the same
  // on the landing page.
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ca]");
    if (!b) return;
    const say = (t) => { b.textContent = t; setTimeout(() => (b.textContent = "Copy"), 1500); };
    if (!navigator.clipboard) return say("Select and copy");
    navigator.clipboard.writeText(b.dataset.ca).then(() => say("Copied"), () => say("Select and copy"));
  });

  // Wide figures and diagrams scroll sideways on small screens. Above each one that does, a
  // line says so; it goes once the reader has scrolled it (home.js does the same on the
  // landing page).
  const swipeHints = () => {
    for (const box of document.querySelectorAll(".scroll, .diagram__scroll, .prose .diagram")) {
      let hint = box.previousElementSibling?.classList.contains("swipe") ? box.previousElementSibling : null;
      if (!hint) {
        hint = document.createElement("p");
        hint.className = "swipe";
        hint.setAttribute("aria-hidden", "true");
        hint.textContent = "Swipe to see the rest \u2192";
        box.before(hint);
        box.addEventListener("scroll", () => { box.dataset.swiped = "1"; hint.hidden = true; }, { once: true, passive: true });
      }
      hint.hidden = box.dataset.swiped === "1" || box.scrollWidth <= box.clientWidth + 4;
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", swipeHints);
  else swipeHints();
  let swipeTimer = 0;
  window.addEventListener("resize", () => { clearTimeout(swipeTimer); swipeTimer = setTimeout(swipeHints, 150); });

  // A code block or table that scrolls sideways can be reached and scrolled with the keyboard.
  let scrollTimer = 0;
  const scrollers = () => {
    for (const box of document.querySelectorAll("main pre, main table, .table, .scroll, .diagram__scroll, .prose .diagram")) {
      const scrolls = box.scrollWidth > box.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(box).overflowX);
      if (scrolls && !box.hasAttribute("tabindex")) { box.tabIndex = 0; box.dataset.scroller = ""; }
      else if (!scrolls && "scroller" in box.dataset) { box.removeAttribute("tabindex"); delete box.dataset.scroller; }
    }
  };
  if (document.readyState === "complete") scrollers();
  else window.addEventListener("load", scrollers);
  window.addEventListener("resize", () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(scrollers, 150); });

  // The Connect button's script, on a page that doesn't load it itself.
  const wallet = () => {
    if (window.NeuronWallet || !document.querySelector("[data-nav-connect]")) return;
    document.head.append(Object.assign(document.createElement("script"), { src: `${root}wallet.js` }));
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wallet);
  else wallet();

  // Mobile menu: opens and closes at once (Doherty), closes on a link or Escape.
  const nav = document.querySelector("[data-nav]");
  const toggle = document.querySelector("[data-nav-toggle]");
  const menu = document.querySelector("[data-nav-menu]");
  if (!nav || !toggle || !menu) return;
  const setOpen = (open) => {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));
  menu.addEventListener("click", (e) => {
    if (e.target.closest("a")) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && nav.classList.contains("is-open")) {
      setOpen(false);
      toggle.focus();
    }
  });
})();
