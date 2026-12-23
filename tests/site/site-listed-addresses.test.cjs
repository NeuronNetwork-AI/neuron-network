const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ORIGIN, problemWith } = require("./site-links.cjs");

const SITE = path.join(__dirname, "..", "..", "apps", "site");
const read = (file) => fs.readFileSync(path.join(SITE, file), "utf8");
const leadingNowhere = (addresses) => addresses.filter((address) => problemWith(SITE, new URL(address, ORIGIN)));

test("every address in the sitemap leads to a page", () => {
  const listed = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => address);

  const broken = leadingNowhere(listed);

  assert.ok(listed.includes("https://neuronnetwork.dev/docs/what-runs-where/"));
  assert.deepEqual(broken, []);
});

test("every address of the site in llms.txt leads to a page", () => {
  const listed = [...read("llms.txt").matchAll(/https:\/\/neuronnetwork\.dev[\w\/.#-]*[\w\/]|(?<=[\s(])\/[a-z-]+\//g)].map(([address]) => address);

  const broken = leadingNowhere(listed);

  assert.ok(listed.includes("https://neuronnetwork.dev/docs/how-it-works/"));
  assert.deepEqual(broken, []);
});
