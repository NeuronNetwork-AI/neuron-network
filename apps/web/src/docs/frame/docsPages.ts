import type { MenuPage } from "../../chrome/links.ts";

export type DocsLink = {
  readonly label: string;
  readonly href: string;
};

export type DocsGroup = {
  readonly group: string;
  readonly pages: readonly DocsLink[];
};

const ROADMAP = "/docs/roadmap/";

export const DOCS_GROUPS: readonly DocsGroup[] = [
  { group: "Roadmap", pages: [{ label: "What's done and what's next", href: ROADMAP }] },
  {
    group: "About Neuron Network",
    pages: [
      { label: "What runs where", href: "/docs/what-runs-where/" },
      { label: "How it works", href: "/docs/how-it-works/" },
    ],
  },
  {
    group: "Get started",
    pages: [
      { label: "Overview", href: "/docs/" },
      { label: "Quickstart", href: "/docs/quickstart.html" },
      { label: "Allowances and receipts", href: "/docs/concepts.html" },
    ],
  },
  { group: "The model", pages: [{ label: "The language model", href: "/docs/llm.html" }] },
  {
    group: "Build",
    pages: [
      { label: "Agent plugin", href: "/docs/agent.html" },
      { label: "TypeScript SDK", href: "/docs/sdk.html" },
      { label: "Ask a model from your app", href: "/docs/ask-a-model.html" },
      { label: "Programs reference", href: "/docs/programs.html" },
    ],
  },
  {
    group: "Neuron Network",
    pages: [{ label: "Neuron Network (the rollup)", href: "/docs/rollup.html" }],
  },
  {
    group: "Trust",
    pages: [{ label: "Security & trust model", href: "/docs/security.html" }],
  },
];

const IN_ORDER = DOCS_GROUPS.flatMap(({ pages }) => pages);

export type DocsPlace = {
  readonly current: DocsLink | null;
  readonly previous: DocsLink | null;
  readonly next: DocsLink | null;
};

export function placeOf(path: string): DocsPlace {
  const at = IN_ORDER.findIndex(({ href }) => href === path);
  if (at < 0) return { current: null, previous: null, next: null };
  return {
    current: IN_ORDER[at] ?? null,
    previous: IN_ORDER[at - 1] ?? null,
    next: IN_ORDER[at + 1] ?? null,
  };
}

export function headerPageOf(path: string): MenuPage {
  return path === ROADMAP ? "roadmap" : "docs";
}
