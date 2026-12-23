import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../testing/renderPage.tsx";
import { SiteHeader } from "./SiteHeader.tsx";

const menuButton = () => screen.getByRole("button", { name: "Menu" });

test("the menu marks the page the reader is on, and only that one", () => {
  renderPage(<SiteHeader menuPage="models" section="Models" />);

  const links = within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link");
  const marked = links.filter((link) => link.getAttribute("aria-current") === "page");

  expect(marked.map((link) => link.textContent)).toEqual(["Models"]);
});

test("the menu button opens the menu", async () => {
  renderPage(<SiteHeader />);

  await userEvent.click(menuButton());

  expect(menuButton().getAttribute("aria-expanded")).toBe("true");
});

test("Escape closes the menu and returns to its button", async () => {
  renderPage(<SiteHeader />);
  await userEvent.click(menuButton());
  await userEvent.tab();

  await userEvent.keyboard("{Escape}");

  expect(menuButton().getAttribute("aria-expanded")).toBe("false");
  expect(menuButton()).toBe(document.activeElement);
});
