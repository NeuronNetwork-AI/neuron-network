import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";
import { renderPage } from "../testing/renderPage.tsx";
import { SiteHeader } from "./SiteHeader.tsx";

const menuButton = () => screen.getByRole("button", { name: "Menu" });
const exploreButton = () => screen.getByRole("button", { name: "Explore" });
const isExpanded = (button: HTMLElement) => button.getAttribute("aria-expanded");
const menuLinks = () =>
  within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link");

test("the menu leads to every part of the site", () => {
  renderPage(<SiteHeader />);

  expect(menuLinks().map((link) => link.getAttribute("href"))).toEqual([
    "/terminal/",
    "/story/",
    "/models/",
    "/explorer/",
    "/operators/",
    "/checkup/",
    "/docs/",
    "/docs/roadmap/",
    "https://github.com/NeuronNetwork-AI",
    "https://pump.fun/coin/9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump",
  ]);
});

test("the pill opens the token's page on pump.fun in a new tab", () => {
  renderPage(<SiteHeader />);

  const pill = screen.getByRole("link", { name: "NEURON on pump.fun" });

  expect(pill.getAttribute("target")).toBe("_blank");
  expect(pill.getAttribute("rel")).toBe("noopener");
});

test("the menu marks the page the reader is on, and only that one", () => {
  renderPage(<SiteHeader menuPage="models" />);

  const marked = menuLinks().filter((link) => link.getAttribute("aria-current") === "page");

  expect(marked.map((link) => link.getAttribute("href"))).toEqual(["/models/"]);
});

describe("the menu button on a phone", () => {
  test("opens the menu", async () => {
    renderPage(<SiteHeader />);

    await userEvent.click(menuButton());

    expect(isExpanded(menuButton())).toBe("true");
  });

  test("gets the focus back when Escape closes the menu", async () => {
    renderPage(<SiteHeader />);
    await userEvent.click(menuButton());
    await userEvent.tab();

    await userEvent.keyboard("{Escape}");

    expect(isExpanded(menuButton())).toBe("false");
    expect(menuButton()).toBe(document.activeElement);
  });
});

describe("Explore", () => {
  test("opens under the mouse, stays open at a click and closes when the mouse leaves", async () => {
    renderPage(<SiteHeader />);

    await userEvent.hover(exploreButton());
    expect(isExpanded(exploreButton())).toBe("true");
    await userEvent.click(exploreButton());
    expect(isExpanded(exploreButton())).toBe("true");
    await userEvent.unhover(exploreButton());

    expect(isExpanded(exploreButton())).toBe("false");
  });

  test("opens and closes from the keyboard", async () => {
    renderPage(<SiteHeader />);
    exploreButton().focus();

    await userEvent.keyboard("{Enter}");
    expect(isExpanded(exploreButton())).toBe("true");
    await userEvent.keyboard("{Enter}");

    expect(isExpanded(exploreButton())).toBe("false");
  });

  test("closes when the focus moves past its last link", async () => {
    renderPage(<SiteHeader />);
    exploreButton().focus();
    await userEvent.keyboard("{Enter}");

    await userEvent.tab();
    expect(isExpanded(exploreButton())).toBe("true");
    screen.getByRole("link", { name: "Docs" }).focus();
    await screen.findByRole("button", { name: "Explore", expanded: false });

    expect(isExpanded(exploreButton())).toBe("false");
  });

  test("closes at a click elsewhere", async () => {
    renderPage(<SiteHeader />);
    exploreButton().focus();
    await userEvent.keyboard("{Enter}");

    await userEvent.click(document.body);

    expect(isExpanded(exploreButton())).toBe("false");
  });
});
