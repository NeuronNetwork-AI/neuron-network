import { JSDOM } from "jsdom";

export const SITE_URL = "https://neuronnetwork.dev";

export type PageFacts = {
  readonly title: string;
  readonly description: string;
  readonly address: string;
  readonly document: Document;
};

function attributeOf(page: Document, selector: string, name: string): string {
  return page.querySelector(selector)?.getAttribute(name) ?? "";
}

export function isListed(page: Document): boolean {
  return !attributeOf(page, 'meta[name="robots"]', "content").includes("noindex");
}

export function readPage(html: string): PageFacts | null {
  const { document } = new JSDOM(html).window;
  if (!isListed(document)) return null;
  return {
    title: document.title,
    description: attributeOf(document, 'meta[name="description"]', "content"),
    address: attributeOf(document, 'link[rel="canonical"]', "href"),
    document,
  };
}

export function pathOf({ address }: PageFacts): string {
  return new URL(address).pathname;
}
