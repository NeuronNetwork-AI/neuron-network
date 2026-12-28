import fs from "node:fs";
import path from "node:path";
import { loadPage } from "./page.cjs";
import { fakeDocument } from "./dom.cjs";

type Shown = {
  textContent: string;
  className: string;
  getAttribute: (name: string) => string | null;
  hasAttribute: (name: string) => boolean;
  querySelector: (selector: string) => Shown;
  click: () => void;
};
export type DocsPage = { $: (selector: string) => Shown; $$: (selector: string) => Shown[]; settle: (upTo?: number) => Promise<void> };
type Script = { getAttribute: (name: "src") => string };

const SITE = path.join(import.meta.dirname, "..", "..", "apps", "site");
const ORIGIN = "https://neuronnetwork.dev";

const fileAt = (pathname: string): string => (pathname.endsWith("/") ? `${pathname}index.html` : pathname).slice(1);

function scriptsOf(html: string, url: string): string[] {
  const document = fakeDocument(fs.readFileSync(path.join(SITE, html), "utf8"), {});
  return document.querySelectorAll("script[src]").map((tag: Script) => new URL(tag.getAttribute("src"), url).pathname.slice(1));
}

export function openDocsPage(address: string, { width = 1280, globals = {} }: { width?: number; globals?: object } = {}): DocsPage {
  const url = `${ORIGIN}${address}`;
  const html = fileAt(address);
  const matchMedia = (query: string) => ({ matches: query === "(max-width: 959px)" && width <= 959 });
  return loadPage({ html, scripts: scriptsOf(html, url), url, globals: { matchMedia, ...globals } });
}

export const links = (page: DocsPage, selector: string): [label: string, href: string | null][] => page.$$(selector).map((a) => [a.textContent, a.getAttribute("href")]);
