import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";

const ROADMAP = "/docs/roadmap/";
const HOW_IT_WORKS = "/docs/how-it-works/";
const WHAT_RUNS_WHERE = "/docs/what-runs-where/";

async function openEveryStep(page: Page): Promise<void> {
  const opened = await page
    .getByRole("main")
    .locator("summary")
    .evaluateAll((steps) =>
      steps.map((step) => step.dispatchEvent(new MouseEvent("click", { bubbles: true }))),
    );
  if (opened.length !== 14) throw new Error(`expected 14 steps, found ${opened.length}`);
  await page.waitForTimeout(100);
}

async function focusFirstStepByKeyboard(page: Page): Promise<void> {
  const step = page.getByRole("main").locator("summary").first();
  await step.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
}

async function scrollWideFigures(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll("main .scroll, main .table").forEach((box) => box.scrollBy(200, 0));
  });
  await page.waitForTimeout(100);
}

async function copyTheTokenAddressAndHoldTheAnswer(page: Page): Promise<void> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => {
    window.setTimeout = new Proxy(window.setTimeout, { apply: () => 0 });
  });
  await page.getByRole("main").getByRole("button", { name: "Copy" }).click();
  await page.getByRole("main").getByRole("button", { name: "Copied" }).waitFor();
}

export const scenarios: readonly Scenario[] = [
  { name: "designed roadmap", path: ROADMAP, answers: {} },
  { name: "designed roadmap every step open", path: ROADMAP, answers: {}, act: openEveryStep },
  {
    name: "designed roadmap step focused",
    path: ROADMAP,
    answers: {},
    act: focusFirstStepByKeyboard,
  },
  { name: "designed how it works", path: HOW_IT_WORKS, answers: {} },
  {
    name: "designed how it works figures scrolled",
    path: HOW_IT_WORKS,
    answers: {},
    act: scrollWideFigures,
  },
  { name: "designed how it works at a section", path: `${HOW_IT_WORKS}#s-measured`, answers: {} },
  { name: "designed what runs where", path: WHAT_RUNS_WHERE, answers: {} },
  {
    name: "designed what runs where address copied",
    path: WHAT_RUNS_WHERE,
    answers: {},
    act: copyTheTokenAddressAndHoldTheAnswer,
  },
];
