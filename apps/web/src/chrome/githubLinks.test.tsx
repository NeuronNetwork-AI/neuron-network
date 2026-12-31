import type { ReactElement } from "react";
import { screen, within } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { NotFoundPage } from "../notFound/NotFoundPage.tsx";
import { StoryPage } from "../story/StoryPage.tsx";
import { TerminalPage } from "../terminal/TerminalPage.tsx";
import { renderPage } from "../testing/renderPage.tsx";

const PLACES: readonly (readonly [string, ReactElement, () => HTMLElement])[] = [
  ["the footer", <NotFoundPage key="footer" />, () => screen.getByRole("contentinfo")],
  ["the story's last line", <StoryPage key="story" />, () => screen.getByRole("contentinfo")],
  [
    "the terminal's menu",
    <TerminalPage key="terminal" />,
    () => screen.getByRole("navigation", { name: "Pages" }),
  ],
];

test.each(PLACES)("%s leads to our GitHub", (_, page, place) => {
  renderPage(page);

  const link = within(place()).getByRole("link", { name: "GitHub" });

  expect(link.getAttribute("href")).toBe("https://github.com/NeuronNetwork-AI");
});
