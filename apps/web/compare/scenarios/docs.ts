import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";

async function openDocsMenu(page: Page): Promise<void> {
  const menu = page.locator("summary");
  if (await menu.isVisible()) await menu.click();
}

async function copyFirstCodeBlockAndHoldTheAnswer(page: Page): Promise<void> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => {
    window.setTimeout = new Proxy(window.setTimeout, { apply: () => 0 });
  });
  await page.getByRole("main").getByRole("button", { name: "Copy" }).first().click();
}

async function scrollWideBoxes(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll(".diagram").forEach((box) => box.scrollBy(40, 0));
  });
  await page.waitForTimeout(100);
}

export const scenarios: readonly Scenario[] = [
  { name: "docs overview", path: "/docs/", answers: {} },
  { name: "docs quickstart", path: "/docs/quickstart.html", answers: {} },
  { name: "docs concepts", path: "/docs/concepts.html", answers: {} },
  { name: "docs agent plugin", path: "/docs/agent.html", answers: {} },
  { name: "docs sdk", path: "/docs/sdk.html", answers: {} },
  { name: "docs ask a model", path: "/docs/ask-a-model.html", answers: {} },
  { name: "docs rollup", path: "/docs/rollup.html", answers: {} },
  { name: "docs programs", path: "/docs/programs.html", answers: {} },
  {
    name: "docs programs at an instruction",
    path: "/docs/programs.html#neuron-bridge-rollup-withdraw",
    answers: {},
  },
  { name: "docs security", path: "/docs/security.html", answers: {} },
  { name: "docs language model", path: "/docs/llm.html", answers: {} },
  { name: "docs menu open", path: "/docs/concepts.html", answers: {}, act: openDocsMenu },
  {
    name: "docs code copied",
    path: "/docs/quickstart.html",
    answers: {},
    act: copyFirstCodeBlockAndHoldTheAnswer,
  },
  { name: "docs diagram scrolled", path: "/docs/", answers: {}, act: scrollWideBoxes },
];
