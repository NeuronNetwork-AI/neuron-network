const test = require("node:test");
const assert = require("node:assert/strict");
const { openDocsPage, links } = require("./docs-page.cjs");

const pager = (address) => links(openDocsPage(address), ".pager a");

test("the first docs page offers only the next one", () => {
  const offered = pager("/docs/roadmap/");

  assert.deepEqual(offered, [["NextWhat runs where", "/docs/what-runs-where/"]]);
});

test("the pager crosses from a page in a folder to a flat page", () => {
  const offered = pager("/docs/how-it-works/");

  assert.deepEqual(offered, [["PreviousWhat runs where", "/docs/what-runs-where/"], ["NextOverview", "/docs/"]]);
});

test("the pager crosses from a flat page back to a page in a folder", () => {
  const offered = pager("/docs/");

  assert.deepEqual(offered, [["PreviousHow it works", "/docs/how-it-works/"], ["NextQuickstart", "/docs/quickstart.html"]]);
});

test("the last docs page offers only the previous one", () => {
  const offered = pager("/docs/security.html");

  assert.deepEqual(offered, [["PreviousNeuron Network (the rollup)", "/docs/rollup.html"]]);
});
