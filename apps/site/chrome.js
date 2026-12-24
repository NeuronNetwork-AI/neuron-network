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
(() => {
  const head = document.querySelector("[data-site-header]");
  const foot = document.querySelector("[data-site-footer]");
  const root = (head || foot)?.dataset.root ?? "";
  // Clean URLs: the homepage is "./" (or "../", "/"), never index.html.
  const home = root || "./";

  // Order of importance, the one action (Connect) last (serial position).
  // The order is the user's (2026-12-16): the live story, a reader's own terminal (terminal/),
  // where they talk to the model themselves, the explorer, the operators (operators/), the people
  // who run a node of the chain, then the wallet check-up (checkup/), the docs and the Roadmap
  // (docs/roadmap/), which lights up itself, not Docs. The pages that explain, What runs where
  // (docs/what-runs-where/) and How it works (docs/how-it-works/), sit in the docs' own menu
  // and light up Docs; the proof stays on the landing page (#proof).
  const LINKS = [
    ["story", "Live story", "story/"],
    ["terminal", "Terminal", "terminal/"],
    ["models", "Models", "models/"],
    ["explorer", "Explorer", "explorer/"],
    ["operators", "Operators", "operators/"],
    ["checkup", "Check-up", "checkup/"],
    ["docs", "Docs", "docs/"],
    ["roadmap", "Roadmap", "docs/roadmap/"],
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
    // How it works, also in the docs' own menu (one more link here and the footer no longer
    // fits on one line).
    ["How it works", "docs/how-it-works/"],
    // Third-party notices: SmolLM2 (Apache-2.0), the Llama 2 tokenizer (stories15M) and the MIT model weights.
    ["Notices", "licenses/NOTICE.txt"],
    ["X", "https://x.com/NeuronNetworkAI"],
  ];
  // NEURON's contract address (the user, 2026-12-16), in every footer so a reader or an AI
  // agent can tell it from the coins that copy the name, with a link to What runs where
  // (docs/what-runs-where/: what runs where, and every official link). index.html carries it inline too.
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
          <p>&copy; ${new Date().getFullYear()} Neuron Network · Live on testnet</p>
          <p class="foot__ca">NEURON contract address <code>${CA}</code> <button type="button" class="copy" data-ca="${CA}">Copy</button> <a href="${root}docs/what-runs-where/">Official links</a></p>
        </div>
      </footer>`;
  }

  // Copy buttons for the contract address (footer, and What runs where). home.js does the same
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

  // "Updating, back in a moment" while the server restarts, on a page that doesn't load it itself.
  if (!window.NeuronUpdating) document.head.append(Object.assign(document.createElement("script"), { src: `${root}updating.js` }));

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
