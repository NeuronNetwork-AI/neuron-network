const fs = require("node:fs");
const path = require("node:path");
const { fakeDocument } = require("./dom.cjs");

const ORIGIN = "https://neuronnetwork.dev";
const SERVED_BY_A_SERVER = /^\/(feed|rpc|sync|go|hit)(\/|$)|^\/checkup\/(scan|permissions|blockhash|health)$|^\/healthz$/;
const NOT_PUBLISHED = /^\/(deploy\/|README\.md$)/;
const REFERENCES = [["a[href]", "href"], ["link[href]", "href"], ["script[src]", "src"], ["img[src]", "src"], ["source[src]", "src"], ["use[href]", "href"], ['meta[property="og:image"]', "content"], ['meta[property="og:url"]', "content"]];

const documentAt = (file) => fakeDocument(fs.readFileSync(file, "utf8"), {});
const isFile = (file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

function fileServed(root, pathname) {
  const asked = path.join(root, decodeURIComponent(pathname));
  return [asked, path.join(asked, "index.html")].find(isFile) ?? null;
}

function hasTarget(file, hash) {
  const id = decodeURIComponent(hash.slice(1));
  return !id || documentAt(file).querySelectorAll("[id]").some((node) => node.id === id);
}

function problemWith(root, url) {
  if (url.origin !== ORIGIN || SERVED_BY_A_SERVER.test(url.pathname)) return null;
  const file = NOT_PUBLISHED.test(url.pathname) ? null : fileServed(root, url.pathname);
  if (!file) return "no such file";
  return file.endsWith(".html") && !hasTarget(file, url.hash) ? "no such id" : null;
}

function addressOf(page) {
  if (page === "404.html") return "/missing/page/";
  return `/${page}`.replace(/\/index\.html$/, "/");
}

function referencesOn(root, page) {
  const document = documentAt(path.join(root, page));
  return REFERENCES.flatMap(([selector, attribute]) => document.querySelectorAll(selector).map((node) => node.getAttribute(attribute)));
}

const pagesIn = (root) => fs.readdirSync(root, { recursive: true }).filter((file) => file.endsWith(".html")).sort();

function brokenLinks(root) {
  return pagesIn(root).flatMap((page) =>
    referencesOn(root, page).flatMap((reference) => {
      const problem = problemWith(root, new URL(reference, `${ORIGIN}${addressOf(page)}`));
      return problem ? [`${page}: ${reference} (${problem})`] : [];
    }));
}

module.exports = { ORIGIN, brokenLinks, pagesIn, problemWith };
