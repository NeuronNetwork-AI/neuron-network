const test = require("node:test");
const assert = require("node:assert/strict");
const { openDocsPage, links } = require("./docs-page.cjs");

const lit = (address) => openDocsPage(address).$$('header [data-nav-menu] a[aria-current="page"]').map((a) => a.textContent);

test("the roadmap lights up Roadmap and not Docs", () => {
  const sections = lit("/docs/roadmap/");

  assert.deepEqual(sections, ["Roadmap"]);
});

for (const address of ["/docs/what-runs-where/", "/docs/how-it-works/"]) {
  test(`${address} lights up Docs`, () => {
    const sections = lit(address);

    assert.deepEqual(sections, ["Docs"]);
  });
}

test("the footer of a page in a docs folder links to the pages at their new addresses", () => {
  const address = "/docs/how-it-works/";
  const page = openDocsPage(address);

  const resolved = links(page, "footer a").map(([label, href]) => [label, new URL(href, `https://neuronnetwork.dev${address}`).href]);

  assert.deepEqual(resolved.filter(([label]) => ["Docs", "How it works", "Official links"].includes(label)), [
    ["Docs", "https://neuronnetwork.dev/docs/"],
    ["How it works", "https://neuronnetwork.dev/docs/how-it-works/"],
    ["Official links", "https://neuronnetwork.dev/docs/what-runs-where/"],
  ]);
});
