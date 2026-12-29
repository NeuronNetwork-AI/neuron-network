import { readFileSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { vi } from "vite-plus/test";
import { fakeNode, OLD_EXPLORER } from "./fakeNode.ts";
import type { NodeScript } from "./fakeNode.ts";

const source = readFileSync(path.join(OLD_EXPLORER, "explorer.js"), "utf8");
const page = readFileSync(path.join(OLD_EXPLORER, "index.html"), "utf8");
const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(page)?.[1] ?? "";

function view(): Element {
  const found = document.querySelector("[data-view]");
  if (!found) throw new Error("the old page has no view");
  return found;
}

type Visit = {
  readonly endpoint?: string;
  readonly fetch?: (url: string, request?: RequestInit) => Promise<Response>;
};

function isLoading(): boolean {
  const shown = view().querySelector(".summary, .notice, .stats-grid");
  return !shown || view().querySelector(".ex-waitline, .sk") !== null;
}

export async function openOldPage(
  script: NodeScript,
  hash: string,
  { endpoint, fetch = fakeNode(script) }: Visit = {},
): Promise<Element> {
  vi.stubGlobal("fetch", fetch);
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
  const network = script.info ? "live" : "devnet";
  if (endpoint) localStorage.setItem("neuron-explorer-endpoint", endpoint);
  const query = endpoint ? "" : `?network=${network}`;
  history.replaceState(null, "", `/explorer/${query}${hash}`);
  runInThisContext(source);
  await vi.waitFor(() => {
    if (isLoading()) throw new Error("still loading");
  });
  return view();
}

export const textsOf = (root: Element, selector: string) =>
  [...root.querySelectorAll(selector)].map((node) => node.textContent ?? "");
