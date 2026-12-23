import { screen, within } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
import { boxesAreWide } from "../../testing/sizes.ts";
import { HowItWorksPage } from "./HowItWorksPage.tsx";

const arrowsWithoutAHead = (figure: HTMLElement) =>
  [...figure.querySelectorAll("[marker-start], [marker-end]")]
    .flatMap((arrow) => [arrow.getAttribute("marker-start"), arrow.getAttribute("marker-end")])
    .filter((head) => head !== null)
    .filter((head) => !figure.querySelector(`marker${head.slice(4, -1)}`));

test("the page keeps the section ids it can be linked to by, with no list of them", () => {
  renderPage(<HowItWorksPage />);

  const headings = within(screen.getByRole("main")).getAllByRole("heading", { level: 2 });

  expect(headings.map((heading) => heading.id)).toEqual([
    "s-system",
    "s-core",
    "s-token",
    "s-builds",
    "s-measured",
    "s-trust",
    "s-new",
    "s-next",
  ]);
  expect(screen.queryByText("On this page")).toBeNull();
});

test("each of the four figures has a head for every arrow it draws", () => {
  renderPage(<HowItWorksPage />);

  const figures = screen.getAllByRole("img", { name: /.{80}/ });

  expect(figures.map((figure) => arrowsWithoutAHead(figure))).toEqual([[], [], [], []]);
  expect(figures.map((figure) => figure.querySelectorAll("marker").length)).toEqual([2, 3, 2, 2]);
});

test("figures wider than a phone say to swipe", () => {
  boxesAreWide(960, 320);

  renderPage(<HowItWorksPage />);

  const hints = screen.getAllByText("Swipe to see the rest →");
  expect(hints.map((hint) => hint.hidden)).toEqual([false, false, false, false]);
});

test("a measured row keeps its command and its source in the same cell", () => {
  renderPage(<HowItWorksPage />);

  const row = screen.getByRole("row", { name: /^Solana validator/ });

  expect(within(row).getAllByRole("cell")[2]?.textContent).toBe(
    "123-token story on solana-test-validator, identical to the off-chain referencerun-chain.cjs, Agave 3.0.13",
  );
});
