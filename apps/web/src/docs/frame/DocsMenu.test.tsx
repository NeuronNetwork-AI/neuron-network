import { render, screen, within } from "@testing-library/react";
import { runInNewContext } from "node:vm";
import { expect, test } from "vite-plus/test";
import { DocsMenu } from "./DocsMenu.tsx";

const menuLinks = () =>
  within(screen.getByRole("navigation", { name: "Docs" })).getAllByRole("link");

function openOnScreen(isNarrow: boolean): boolean {
  const { container } = render(<DocsMenu path="/docs/" />);
  const menu = container.querySelector("details");
  const script = container.querySelector("script")?.textContent ?? "";
  runInNewContext(script, {
    document: { currentScript: { previousElementSibling: menu } },
    matchMedia: (query: string) => ({ matches: isNarrow && query === "(max-width: 959px)" }),
  });
  return menu?.hasAttribute("open") ?? false;
}

test("the docs menu links every docs page in reading order", () => {
  render(<DocsMenu path="/docs/" />);

  const links = menuLinks().map((link) => [link.textContent, link.getAttribute("href")]);

  expect(links).toEqual([
    ["What's done and what's next", "/docs/roadmap/"],
    ["What runs where", "/docs/what-runs-where/"],
    ["How it works", "/docs/how-it-works/"],
    ["Overview", "/docs/"],
    ["Quickstart", "/docs/quickstart.html"],
    ["Allowances and receipts", "/docs/concepts.html"],
    ["The language model", "/docs/llm.html"],
    ["Agent plugin", "/docs/agent.html"],
    ["TypeScript SDK", "/docs/sdk.html"],
    ["Ask a model from your app", "/docs/ask-a-model.html"],
    ["Programs reference", "/docs/programs.html"],
    ["Neuron Network (the rollup)", "/docs/rollup.html"],
    ["Security & trust model", "/docs/security.html"],
  ]);
});

test("the docs menu marks the page the reader is on, and names it on a phone", () => {
  const { container } = render(<DocsMenu path="/docs/llm.html" />);

  const marked = menuLinks().filter((link) => link.getAttribute("aria-current") === "page");

  expect(marked.map((link) => link.textContent)).toEqual(["The language model"]);
  expect(container.querySelector("summary")?.textContent).toBe("The language model");
});

test("the docs menu starts closed on a narrow screen", () => {
  expect(openOnScreen(true)).toBe(false);
});

test("the docs menu starts open on a wide screen", () => {
  expect(openOnScreen(false)).toBe(true);
});
