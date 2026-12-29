import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vite-plus/test";
import { readPage } from "./pageFacts.ts";
import type { PageFacts } from "./pageFacts.ts";
import { OLD_SITE, pageFiles, SOURCE } from "./places.ts";

const LONGEST_TITLE = 70;
const SHORTEST_ABOUT = 70;
const LONGEST_ABOUT = 160;

const pages = pageFiles().flatMap((file) => {
  const page = readPage(readFileSync(file, "utf8"));
  return page ? [{ file: path.relative(SOURCE, file), page }] : [];
});
const listFile = (name: string) => readFileSync(path.join(OLD_SITE, name), "utf8");
const addressOf = (file: string) =>
  `https://neuronnetwork.dev/${file.replace(/(^|\/)index\.html$/, "$1")}`;
const shared = ({ document }: PageFacts, name: string) =>
  document.querySelector(`meta[property="og:${name}"]`)?.getAttribute("content");

test.for(pages)("$file tells search engines its address and what it is about", ({ file, page }) => {
  expect(page.address).toBe(addressOf(file));
  expect(shared(page, "url")).toBe(page.address);
  expect(shared(page, "title")).toBeTruthy();
  expect(shared(page, "description")).toBeTruthy();
  expect(page.title.length).toBeLessThanOrEqual(LONGEST_TITLE);
  expect(page.description.length).toBeGreaterThanOrEqual(SHORTEST_ABOUT);
  expect(page.description.length).toBeLessThanOrEqual(LONGEST_ABOUT);
});

test("no two pages share a title or a description", () => {
  expect(new Set(pages.map(({ page }) => page.title)).size).toBe(pages.length);
  expect(new Set(pages.map(({ page }) => page.description)).size).toBe(pages.length);
});

test("the sitemap lists every page meant for search, and nothing else", () => {
  const listed = [...listFile("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, at]) => at);

  expect(new Set(listed)).toEqual(new Set(pages.map(({ page }) => page.address)));
  expect(listed).toHaveLength(pages.length);
});

test("llms.txt links to every page meant for search", () => {
  const list = listFile("llms.txt");

  expect(pages.map(({ page }) => page.address).filter((at) => !list.includes(`(${at})`))).toEqual(
    [],
  );
});
