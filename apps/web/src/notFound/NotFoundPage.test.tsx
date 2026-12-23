import { screen, within } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../testing/renderPage.tsx";
import { NotFoundPage } from "./NotFoundPage.tsx";

test("the missing page leads home and to the story from any address", () => {
  renderPage(<NotFoundPage />);

  const links = within(screen.getByRole("main")).getAllByRole("link");

  expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Go to the home page", "/"],
    ["Watch the live story", "/story/"],
  ]);
});
