const fs = require("node:fs");
const path = require("node:path");
const { loadPage } = require("./page.cjs");
const { fakeDocument } = require("./dom.cjs");

const SITE = path.join(__dirname, "..", "..", "apps", "site");
const ORIGIN = "https://neuronnetwork.dev";

const fileAt = (pathname) => (pathname.endsWith("/") ? `${pathname}index.html` : pathname).slice(1);

function scriptsOf(html, url) {
  const document = fakeDocument(fs.readFileSync(path.join(SITE, html), "utf8"), {});
  return document.querySelectorAll("script[src]").map((tag) => new URL(tag.getAttribute("src"), url).pathname.slice(1));
}

function openDocsPage(address, { width = 1280, globals = {} } = {}) {
  const url = `${ORIGIN}${address}`;
  const html = fileAt(address);
  const matchMedia = (query) => ({ matches: query === "(max-width: 959px)" && width <= 959 });
  return loadPage({ html, scripts: scriptsOf(html, url), url, globals: { matchMedia, ...globals } });
}

const links = (page, selector) => page.$$(selector).map((a) => [a.textContent, a.getAttribute("href")]);

module.exports = { openDocsPage, links };
