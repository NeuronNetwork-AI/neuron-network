import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { brokenLinks, pagesIn } from "./site-links.ts";

const SITE = path.join(import.meta.dirname, "..", "..", "apps", "site");

test("every link, style, script, image and fragment on the site's pages leads somewhere", () => {
  const pages = pagesIn(SITE);

  const broken = brokenLinks(SITE);

  for (const page of ["docs/roadmap/index.html", "docs/what-runs-where/index.html", "docs/how-it-works/index.html"]) assert.ok(pages.includes(page), page);
  assert.deepEqual(broken, []);
});
