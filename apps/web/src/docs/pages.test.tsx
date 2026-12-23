import { screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../testing/renderPage.tsx";
import { ConceptsPage } from "./concepts/ConceptsPage.tsx";
import { OverviewPage } from "./overview/OverviewPage.tsx";
import { QuickstartPage } from "./quickstart/QuickstartPage.tsx";

const headingIds = () =>
  [...document.querySelectorAll("main :is(h2, h3)[id]")].map((heading) => heading.id);

const listedIds = () =>
  [...(screen.getByText("On this page").parentElement?.querySelectorAll("li a") ?? [])].map(
    (link) => link.getAttribute("href"),
  );

test.for([
  ["Overview", OverviewPage, ["layers", "status", "start"]],
  ["Quickstart", QuickstartPage, ["prerequisites", "build", "rollup-tests", "node", "site"]],
  [
    "Allowances and receipts",
    ConceptsPage,
    ["allowances", "requests", "receipts", "tap-for-proof", "settlement"],
  ],
] as const)("%s keeps the heading ids other pages link to", ([, Page, expected]) => {
  renderPage(<Page />);

  expect(headingIds()).toEqual(expected);
  expect(listedIds()).toEqual(expected.map((id) => `#${id}`));
});

test("each heading carries a link to itself, named for it", () => {
  renderPage(<ConceptsPage />);

  const link = screen.getByRole("link", { name: "Link to Ask-first requests" });

  expect(link.getAttribute("href")).toBe("#requests");
});
