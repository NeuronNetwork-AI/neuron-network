import fs from "node:fs";
import path from "node:path";
import { fakeDocument } from "./dom.cjs";

type Tag = { id: string; getAttribute: (name: string) => string };

export const ORIGIN = "https://neuronnetwork.dev";
const SERVED_BY_A_SERVER = /^\/(feed|rpc|sync|go|hit)(\/|$)|^\/checkup\/(scan|permissions|blockhash|health)$|^\/healthz$/;
const NOT_PUBLISHED = /^\/(deploy\/|README\.md$)/;
const REFERENCES: [selector: string, attribute: string][] = [["a[href]", "href"], ["link[href]", "href"], ["script[src]", "src"], ["img[src]", "src"], ["source[src]", "src"], ["use[href]", "href"], ['meta[property="og:image"]', "content"], ['meta[property="og:url"]', "content"]];

const documentAt = (file: string): { querySelectorAll: (selector: string) => Tag[] } => fakeDocument(fs.readFileSync(file, "utf8"), {});
const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

function fileServed(root: string, pathname: string): string | null {
  const asked = path.join(root, decodeURIComponent(pathname));
  return [asked, path.join(asked, "index.html")].find(isFile) ?? null;
}

function hasTarget(file: string, hash: string): boolean {
  const id = decodeURIComponent(hash.slice(1));
  return !id || documentAt(file).querySelectorAll("[id]").some((node) => node.id === id);
}

export function problemWith(root: string, url: URL): string | null {
  if (url.origin !== ORIGIN || SERVED_BY_A_SERVER.test(url.pathname)) return null;
  const file = NOT_PUBLISHED.test(url.pathname) ? null : fileServed(root, url.pathname);
  if (!file) return "no such file";
  return file.endsWith(".html") && !hasTarget(file, url.hash) ? "no such id" : null;
}

function addressOf(page: string): string {
  if (page === "404.html") return "/missing/page/";
  return `/${page}`.replace(/\/index\.html$/, "/");
}

function referencesOn(root: string, page: string): string[] {
  const document = documentAt(path.join(root, page));
  return REFERENCES.flatMap(([selector, attribute]) => document.querySelectorAll(selector).map((node) => node.getAttribute(attribute)));
}

export const pagesIn = (root: string): string[] => fs.readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".html")).sort();

export function brokenLinks(root: string): string[] {
  return pagesIn(root).flatMap((page) =>
    referencesOn(root, page).flatMap((reference) => {
      const problem = problemWith(root, new URL(reference, `${ORIGIN}${addressOf(page)}`));
      return problem ? [`${page}: ${reference} (${problem})`] : [];
    }));
}
