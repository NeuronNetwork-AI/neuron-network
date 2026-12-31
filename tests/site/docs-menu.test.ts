import test from "node:test";
import assert from "node:assert/strict";
import { openDocsPage, links } from "./docs-page.ts";
import type { DocsPage } from "./docs-page.ts";

const MENU = [
  ["What's done and what's next", "/docs/roadmap/"],
  ["What runs where", "/docs/what-runs-where/"],
  ["How it works", "/docs/how-it-works/"],
  ["Overview", "/docs/"],
  ["Quickstart", "/docs/quickstart.html"],
  ["Allowances and receipts", "/docs/concepts.html"],
  ["The language model", "/docs/llm.html"],
  ["Agent plugin", "/docs/agent.html"],
  ["TypeScript SDK", "/docs/sdk.html"],
  ["Ask a model from your app", "/docs/ask-a-model.html"],
  ["Programs reference", "/docs/programs.html"],
  ["Neuron Network (the rollup)", "/docs/rollup.html"],
  ["Security & trust model", "/docs/security.html"],
];
const marked = (page: DocsPage) => links(page, '.docs__menu a[aria-current="page"]').map(([, href]) => href);
const isOpen = (page: DocsPage) => page.$(".docs__menu").hasAttribute("open");

const PAGES_AND_THEIR_MENU_LINK: [address: string, link: string][] = [
  ["/docs/roadmap/", "/docs/roadmap/"],
  ["/docs/roadmap/index.html", "/docs/roadmap/"],
  ["/docs/what-runs-where/", "/docs/what-runs-where/"],
  ["/docs/how-it-works/index.html", "/docs/how-it-works/"],
  ["/docs/", "/docs/"],
  ["/docs/index.html", "/docs/"],
  ["/docs/llm.html", "/docs/llm.html"],
];

for (const [address, link] of PAGES_AND_THEIR_MENU_LINK) {
  test(`the docs menu marks the page you are on when opened as ${address}`, () => {
    const page = openDocsPage(address);

    assert.deepEqual(marked(page), [link]);
  });
}

for (const address of ["/docs/llm.html", "/docs/roadmap/"]) {
  test(`the docs menu links to the same absolute addresses from ${address}`, () => {
    const page = openDocsPage(address);

    assert.deepEqual(links(page, ".docs__menu a"), MENU);
  });
}

test("the docs menu starts closed on a narrow screen", () => {
  const page = openDocsPage("/docs/roadmap/", { width: 390 });

  assert.equal(isOpen(page), false);
});

test("the docs menu starts open on a wide screen", () => {
  const page = openDocsPage("/docs/roadmap/", { width: 1280 });

  assert.equal(isOpen(page), true);
});
