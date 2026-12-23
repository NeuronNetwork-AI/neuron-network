import type { Page, Route } from "playwright-core";
import type { Answer } from "../scenario.ts";

export type Served = {
  readonly chat?: Answer | "never" | "down";
  readonly posts?: readonly Answer[];
  readonly holder?: readonly (Answer | "never")[];
};

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
};

async function give(route: Route, answer: Answer | "never" | "down" | undefined): Promise<void> {
  if (answer === "never") return;
  if (answer === "down") return route.abort();
  const { status, body } = answer ?? { status: 404, body: {} };
  return route.fulfill({ status, headers: HEADERS, json: body });
}

function inTurn<Item>(items: readonly Item[]): () => Item | undefined {
  let next = 0;
  return () => {
    const item = items[Math.min(next, items.length - 1)];
    next += 1;
    return item;
  };
}

export async function serve(page: Page, served: Served): Promise<void> {
  const post = inTurn(served.posts ?? []);
  const holder = inTurn(served.holder ?? []);
  await page.route(/127\.0\.0\.1:4174\/feed\/chat$/, (route) =>
    give(route, route.request().method() === "POST" ? post() : served.chat),
  );
  await page.route(/127\.0\.0\.1:4174\/feed\/holder$/, (route) => give(route, holder()));
}

export async function fakeChatStream(page: Page, events: readonly object[]): Promise<void> {
  await page.addInitScript((first) => {
    class FakeStream {
      readyState = 1;
      onmessage?: (message: object) => void;
      constructor() {
        const say = (said: readonly unknown[]) =>
          said.forEach((event) =>
            setTimeout(() => this.onmessage?.({ data: JSON.stringify(event) }), 0),
          );
        addEventListener("chat-send", (sent) => {
          if (sent instanceof CustomEvent) say([sent.detail].flat());
        });
        setTimeout(() => say(first), 0);
      }
      close() {}
    }
    Object.assign(window, { EventSource: FakeStream });
  }, events);
}

export async function send(page: Page, ...events: readonly object[]): Promise<void> {
  await page.evaluate((later) => {
    dispatchEvent(new CustomEvent("chat-send", { detail: later }));
  }, events);
  await page.waitForTimeout(600);
}
