import type { Page } from "playwright-core";

const NO_SLOW_CALL_LINE =
  "const wait = setTimeout; window.setTimeout = (run, ms) => (ms === 4000 ? 0 : wait(run, ms));";

export async function leaveOutSlowCallLine(page: Page): Promise<void> {
  await page.addInitScript(NO_SLOW_CALL_LINE);
}
