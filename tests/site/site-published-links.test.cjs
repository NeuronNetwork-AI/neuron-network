const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { brokenLinks, pagesIn } = require("./site-links.cjs");

const SITE = path.join(__dirname, "..", "..", "apps", "site");

test("every link, style, script, image and fragment on the site's pages leads somewhere", () => {
  const pages = pagesIn(SITE);

  const broken = brokenLinks(SITE);

  for (const page of ["docs/roadmap/index.html", "docs/what-runs-where/index.html", "docs/how-it-works/index.html"]) assert.ok(pages.includes(page), page);
  assert.deepEqual(broken, []);
});
