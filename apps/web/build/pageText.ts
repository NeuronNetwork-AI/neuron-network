import TurndownService from "turndown";
import { SITE_URL } from "./pageFacts.ts";

const ONLY_ON_SCREEN = ".anchor, .copy, .pager, .swipe, script, svg, wbr";

function cell(words: string): string {
  return ` ${words.replace(/\s+/g, " ").trim().replaceAll("|", "\\|")} |`;
}

function ruleUnder(row: Node): string {
  return `\n|${" --- |".repeat(row.childNodes.length)}`;
}

function tableRow(words: string, row: Node): string {
  const section = row.parentNode;
  if (section?.nodeName === "THEAD") return `\n|${words}${ruleUnder(row)}`;
  const isFirst = !row.previousSibling && !section?.previousSibling;
  const emptyHead = `\n|${"  |".repeat(row.childNodes.length)}${ruleUnder(row)}`;
  return `${isFirst ? emptyHead : ""}\n|${words}`;
}

function createWriter(): TurndownService {
  const writer = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
  });
  writer.addRule("cell", { filter: ["td", "th"], replacement: cell });
  writer.addRule("row", { filter: "tr", replacement: tableRow });
  writer.addRule("rows", { filter: ["thead", "tbody"], replacement: (words) => words });
  writer.addRule("table", { filter: "table", replacement: (words) => `\n\n${words.trim()}\n\n` });
  writer.addRule("summary", {
    filter: "summary",
    replacement: (words) => `\n\n**${words.replace(/\s+/g, " ").replaceAll("**", "").trim()}**\n\n`,
  });
  return writer;
}

function withWholeLinks(main: Element, address: string): void {
  main.querySelectorAll("a[href]").forEach((link) => {
    link.setAttribute("href", new URL(link.getAttribute("href") ?? "", address).href);
  });
}

export function pageText(page: Document, address: string): string {
  const main = page.querySelector("main")?.cloneNode(true);
  if (!(main instanceof (page.defaultView?.Element ?? Element))) {
    throw new Error(`${address} has no main part`);
  }
  main.querySelectorAll(ONLY_ON_SCREEN).forEach((part) => part.remove());
  withWholeLinks(main, address);
  return `${createWriter().turndown(main.innerHTML).trim()}\n\nSource: ${address}\n`;
}

export function textAddressOf(address: string): string {
  const path = address.replace(SITE_URL, "").replace(/\.html$/, "");
  return path.endsWith("/") ? `${path}index.md` : `${path}.md`;
}
