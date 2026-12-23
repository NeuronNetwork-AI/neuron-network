import { screen, within } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
import { DocsFrame } from "./DocsFrame.tsx";
import type { Section } from "./section.ts";

const SECTIONS: readonly Section[] = [
  { id: "public", title: "What is public", level: 2 },
  { id: "private-payments", title: "Private payments", level: 3 },
];

function openDocs(path: string, sections = SECTIONS): void {
  renderPage(
    <DocsFrame path={path} sections={sections}>
      <p>Text</p>
    </DocsFrame>,
  );
}

const litSections = () =>
  within(screen.getByRole("navigation", { name: "Main" }))
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);

test.for([
  ["/docs/roadmap/", "Roadmap"],
  ["/docs/how-it-works/", "Docs"],
] as const)("the header of %s lights up %s alone", ([path, expected]) => {
  openDocs(path);

  expect(litSections()).toEqual([expected]);
});

test("On this page lists second and third level headings in page order", () => {
  openDocs("/docs/security.html");

  const items = screen.getByText("On this page").parentElement?.querySelectorAll("li") ?? [];
  const listed = [...items].map((item) => [item.className, item.innerHTML]);

  expect(listed).toEqual([
    ["toc--h2", '<a href="#public">What is public</a>'],
    ["toc--h3", '<a href="#private-payments">Private payments</a>'],
  ]);
});

test("a page with a single heading has no On this page list", () => {
  openDocs("/docs/security.html", SECTIONS.slice(0, 1));

  expect(screen.queryByText("On this page")).toBeNull();
});

test.for([
  ["Docs", "/docs/"],
  ["How it works", "/docs/how-it-works/"],
  ["Official links", "/docs/what-runs-where/"],
] as const)("the footer under a docs page sends %s to %s", ([label, expected]) => {
  openDocs("/docs/how-it-works/");

  const link = within(screen.getByRole("contentinfo")).getByRole("link", { name: label });

  expect(link.getAttribute("href")).toBe(expected);
});
