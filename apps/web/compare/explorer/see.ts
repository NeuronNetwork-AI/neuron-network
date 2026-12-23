import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import type { NodeScript } from "../../src/explorer/testing/fakeNode.ts";
import { answerWith, DEVNET_CALLS, LIVE_CALLS } from "./route.ts";

export const SETTLE_AFTER_CLICK_MS = 500;

export async function press(page: Page, words: string): Promise<void> {
  await page
    .locator("summary", { hasText: words })
    .or(page.getByText(words, { exact: true }))
    .first()
    .click();
  await page.waitForTimeout(SETTLE_AFTER_CLICK_MS);
}

const DRAWN_MS = 2000;

export function onceDrawn(scenario: Scenario): Scenario {
  const act = async (page: Page) => {
    await page.waitForTimeout(DRAWN_MS);
    await scenario.act?.(page);
  };
  return { ...scenario, act };
}

type Seen = Omit<Scenario, "answers" | "prepare">;

export function onDevnet(seen: Seen, script: NodeScript): Scenario {
  const prepare = (page: Page) => answerWith(page, DEVNET_CALLS, script);
  return { ...seen, path: `/explorer/?network=devnet${seen.path}`, answers: {}, prepare };
}

export function onLive(seen: Seen, script: NodeScript): Scenario {
  const prepare = (page: Page) => answerWith(page, LIVE_CALLS, script);
  return { ...seen, path: `/explorer/?network=live${seen.path}`, answers: {}, prepare };
}
