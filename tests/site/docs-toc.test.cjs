const test = require("node:test");
const assert = require("node:assert/strict");
const { openDocsPage, links } = require("./docs-page.cjs");

test("On this page lists the headings of What runs where that can be linked to", () => {
  const page = openDocsPage("/docs/what-runs-where/");

  assert.deepEqual(links(page, "[data-docs-toc] a"), [["What runs where", "#where-h"], ["Official links and addresses", "#links-h"]]);
});

test("On this page lists second and third level headings in page order", () => {
  const page = openDocsPage("/docs/security.html");

  const listed = page.$$("[data-docs-toc] li").map((item) => [item.className, item.querySelector("a").getAttribute("href")]);

  assert.deepEqual(listed.slice(0, 5), [["toc--h2", "#enforced"], ["toc--h2", "#proven"], ["toc--h2", "#public"], ["toc--h3", "#private-payments"], ["toc--h2", "#rollup"]]);
});
