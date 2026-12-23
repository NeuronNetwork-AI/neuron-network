import type { Page } from "playwright-core";

const PAST_THE_FIRST_BURST_MS = 1600;

export async function fakeFeed(page: Page, events: readonly object[]): Promise<void> {
  await page.addInitScript((first) => {
    Math.random = () => 0;
    const say = (feed: { onmessage?: (message: object) => void }, events: readonly unknown[]) =>
      events.forEach((event) =>
        setTimeout(() => feed.onmessage?.({ data: JSON.stringify(event), lastEventId: "" }), 0),
      );
    class FakeFeed {
      static CLOSED = 2;
      readyState = 1;
      onmessage?: (message: object) => void;
      onerror?: () => void;
      constructor() {
        addEventListener("story-send", (sent) => {
          if (sent instanceof CustomEvent) say(this, [sent.detail].flat());
        });
        addEventListener("story-drop", () => this.onerror?.());
        setTimeout(() => say(this, first), 0);
      }
      close() {}
    }
    Object.assign(window, { EventSource: FakeFeed });
  }, events);
}

export async function unreachableFeed(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class NoFeed {
      onerror?: () => void;
      constructor() {
        setTimeout(() => this.onerror?.(), 0);
      }
      close() {}
    }
    Object.assign(window, { EventSource: NoFeed });
  });
}

export async function send(page: Page, ...events: readonly object[]): Promise<void> {
  await page.waitForTimeout(PAST_THE_FIRST_BURST_MS);
  await page.evaluate((later) => {
    dispatchEvent(new CustomEvent("story-send", { detail: later }));
  }, events);
  await page.waitForTimeout(200);
}

export async function restAtNewest(page: Page): Promise<void> {
  await page.getByRole("log").evaluate((log) => {
    log.scrollTop = 0;
    log.scrollTop = log.scrollHeight;
  });
  await page.waitForTimeout(200);
}

export async function repaint(page: Page): Promise<void> {
  const size = page.viewportSize();
  if (!size) return;
  await page.setViewportSize({ width: size.width + 40, height: size.height + 40 });
  await page.setViewportSize(size);
  await page.waitForTimeout(200);
}

export async function drop(page: Page): Promise<void> {
  await page.evaluate(() => void dispatchEvent(new CustomEvent("story-drop")));
  await page.waitForTimeout(200);
}
