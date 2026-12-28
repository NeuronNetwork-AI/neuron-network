import type { ReactElement } from "react";
import { expect, test } from "vite-plus/test";
import { HomePage } from "../../home/HomePage.tsx";
import { fakeEnvironment } from "../../home/testing/fakeStage.ts";
import { NotFoundPage } from "../../notFound/NotFoundPage.tsx";
import { StoryPage } from "../../story/StoryPage.tsx";
import { TerminalPage } from "../../terminal/TerminalPage.tsx";
import { renderPage } from "../../testing/renderPage.tsx";

const PAGES: readonly (readonly [string, ReactElement])[] = [
  ["the homepage", <HomePage key="home" environment={fakeEnvironment} />],
  ["the story", <StoryPage key="story" />],
  ["the terminal", <TerminalPage key="terminal" />],
  ["every other page", <NotFoundPage key="other" />],
];

test.each(PAGES)("%s has one field of dust behind it, silent to screen readers", (_, page) => {
  renderPage(page);

  const backdrops = [...document.querySelectorAll(".backdrop")];

  expect(backdrops.map((canvas) => canvas.getAttribute("aria-hidden"))).toEqual(["true"]);
});
