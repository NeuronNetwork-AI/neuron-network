// Neuron docs shell: sidebar, "on this page", prev/next, copy buttons.
// Pages are plain HTML; this file is the single source for navigation.
(() => {
  // The Roadmap comes first, as its own group, then the pages that explain what runs where and
  // how it works. Each of those three is a folder of its own (docs/roadmap/), so its address
  // has no ".html"; they keep their own look inside the docs column. The pager (previous and
  // next) walks every page in this order. Every href is relative to the docs' root.
  const PAGES = [
    { group: "Roadmap", items: [
      ["What's done and what's next", "roadmap/"],
    ]},
    { group: "About Neuron Network", items: [
      ["What runs where", "what-runs-where/"],
      ["How it works", "how-it-works/"],
    ]},
    { group: "Get started", items: [
      ["Overview", "./"],
      ["Quickstart", "quickstart.html"],
      ["Allowances and receipts", "concepts.html"],
    ]},
    { group: "The model", items: [
      ["The language model", "llm.html"],
    ]},
    { group: "Build", items: [
      ["Agent plugin", "agent.html"],
      ["TypeScript SDK", "sdk.html"],
      ["Ask a model from your app", "ask-a-model.html"],
      ["Programs reference", "programs.html"],
    ]},
    { group: "Neuron Network", items: [
      ["Neuron Network (the rollup)", "rollup.html"],
    ]},
    { group: "Trust", items: [
      ["Security & trust model", "security.html"],
    ]},
  ];

  // The docs' root is the folder this script is in, so a page in docs/ and one in docs/roadmap/
  // build the same links. A folder's address and its index.html are the same page.
  const script = document.currentScript || document.querySelector('script[src$="docs.js"]');
  const docsRoot = new URL("./", script ? script.src : location.href);
  const samePage = (path) => path.replace(/\/index\.html$/, "/");
  const here = samePage(location.pathname);
  const menu = PAGES.map(({ group, items }) => ({
    group,
    items: items.map(([label, href]) => [label, new URL(href, docsRoot).pathname]),
  }));
  const flat = menu.flatMap((g) => g.items);
  const idx = flat.findIndex(([, path]) => samePage(path) === here);
  const current = idx >= 0 ? flat[idx][1] : null;

  // The site header and footer come from ../chrome.js, shared with every other page.

  const side = document.querySelector("[data-docs-nav]");
  if (side) {
    side.setAttribute("aria-label", "Docs pages");
    const groups = menu.map((g) => `
      <p class="docs__group">${g.group}</p>
      <ul>${g.items.map(([label, path]) => `<li><a href="${path}"${path === current ? ' aria-current="page"' : ""}>${label}</a></li>`).join("")}</ul>`).join("");
    side.innerHTML = `
      <details class="docs__menu" open>
        <summary>${idx >= 0 ? flat[idx][0] : "Menu"}</summary>
        <nav aria-label="Docs">${groups}</nav>
      </details>`;
    // Collapsed by default on small screens.
    if (window.matchMedia("(max-width: 959px)").matches) side.querySelector("details").removeAttribute("open");
  }

  const main = document.querySelector(".docs__main");
  const toc = document.querySelector("[data-docs-toc]");
  if (main && toc) {
    const heads = [...main.querySelectorAll("h2[id], h3[id]")];
    if (heads.length > 1) {
      toc.innerHTML = `<p class="docs__group">On this page</p><ul>${heads
        .map((h) => `<li class="toc--${h.tagName.toLowerCase()}"><a href="#${h.id}">${h.textContent}</a></li>`)
        .join("")}</ul>`;
    }
    // Anchor links on headings.
    heads.forEach((h) => {
      const a = document.createElement("a");
      a.className = "anchor";
      a.href = `#${h.id}`;
      a.setAttribute("aria-label", `Link to ${h.textContent}`);
      a.textContent = "#";
      h.append(a);
    });
  }

  if (main && idx >= 0) {
    const prev = flat[idx - 1];
    const next = flat[idx + 1];
    const nav = document.createElement("nav");
    nav.className = "pager";
    nav.setAttribute("aria-label", "Previous and next page");
    nav.innerHTML = `${prev ? `<a href="${prev[1]}"><span>Previous</span>${prev[0]}</a>` : "<span></span>"}${next ? `<a class="pager__next" href="${next[1]}"><span>Next</span>${next[0]}</a>` : ""}`;
    main.append(nav);
  }

  // Identifiers in table cells (neuron_settlement, challenge_window_slots) may break after an
  // underscore, so on phones a table fits by wrapping a name at a word, never mid-word.
  document.querySelectorAll(".prose td code").forEach((code) => {
    if (code.children.length || !code.textContent.includes("_")) return;
    const parts = code.textContent.split("_");
    code.textContent = "";
    parts.forEach((part, i) => {
      code.append(i < parts.length - 1 ? `${part}_` : part);
      if (i < parts.length - 1) code.append(document.createElement("wbr"));
    });
  });

  // Copy buttons on code blocks.
  document.querySelectorAll(".prose pre").forEach((pre) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy";
    button.textContent = "Copy";
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(pre.innerText);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Select and copy";
      }
      setTimeout(() => (button.textContent = "Copy"), 1500);
    });
    pre.parentElement.classList.add("has-copy");
    pre.before(button);
  });
})();
