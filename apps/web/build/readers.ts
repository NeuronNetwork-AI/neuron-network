import { readFileSync } from "node:fs";
import path from "node:path";
import type { HtmlTagDescriptor, Plugin } from "vite-plus";
import { DOCS_GROUPS } from "../src/docs/frame/docsPages.ts";
import { pathOf, readPage, SITE_URL } from "./pageFacts.ts";
import { pageText, textAddressOf } from "./pageText.ts";
import { OLD_SITE } from "./places.ts";
import { structuredData } from "./structuredData.ts";

const DOCS_IN_ORDER = DOCS_GROUPS.flatMap(({ pages }) => pages.map(({ href }) => href));
const ALL_DOCS = "llms-full.txt";
const POINTERS = `
## The docs as plain text

- [Every docs page in one file](${SITE_URL}/${ALL_DOCS})
- Each docs page also has a Markdown copy: replace ".html" with ".md", or add "index.md" to an address that ends in "/".
`;

function dataTag(data: string): HtmlTagDescriptor {
  return {
    tag: "script",
    attrs: { type: "application/ld+json" },
    children: data,
    injectTo: "head",
  };
}

function textTag(address: string): HtmlTagDescriptor {
  const attrs = { rel: "alternate", type: "text/markdown", href: textAddressOf(address) };
  return { tag: "link", attrs, injectTo: "head" };
}

function allDocs(texts: ReadonlyMap<string, string>): string {
  return DOCS_IN_ORDER.map((address) => {
    const text = texts.get(address);
    if (!text) throw new Error(`${address} is in the docs menu but was not built`);
    return text;
  }).join("\n---\n\n");
}

export function writeForReaders(): Plugin {
  const texts = new Map<string, string>();
  return {
    name: "readers-build",
    apply: "build",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler: (html) => {
        const page = readPage(html);
        if (!page) return [];
        const tags = [dataTag(structuredData(page))];
        if (!DOCS_IN_ORDER.includes(pathOf(page))) return tags;
        texts.set(pathOf(page), pageText(page.document, page.address));
        return [...tags, textTag(page.address)];
      },
    },
    generateBundle: {
      order: "post",
      handler() {
        texts.forEach((source, address) =>
          this.emitFile({ type: "asset", fileName: textAddressOf(address).slice(1), source }),
        );
        this.emitFile({ type: "asset", fileName: ALL_DOCS, source: allDocs(texts) });
        const about = readFileSync(path.join(OLD_SITE, "llms.txt"), "utf8");
        this.emitFile({ type: "asset", fileName: "llms.txt", source: `${about}${POINTERS}` });
      },
    },
  };
}
