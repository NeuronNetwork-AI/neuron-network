import path from "node:path";
import { build } from "vite-plus";
import type { Browser, Page } from "playwright-core";
import { picturesOf } from "./pictures.ts";
import type { Scenario } from "./scenario.ts";

const SERVER_CALLS = /^http:\/\/127\.0\.0\.1:4174\//;
const NOW = new Date("2026-12-23T12:00:00Z");
const SETTLE_MS = 900;

export type Look = {
  readonly pictures: readonly Buffer[];
  readonly outline: readonly string[];
};

export async function outlineScript(): Promise<string> {
  const entry = path.join(import.meta.dirname, "outline.ts");
  const result = await build({
    configFile: false,
    logLevel: "error",
    build: { write: false, lib: { entry, formats: ["iife"], name: "outline" } },
  });
  const [bundle] = Array.isArray(result) ? result : [result];
  if (!bundle || !("output" in bundle)) throw new Error("the outline script did not build");
  return bundle.output[0].code;
}

async function answerCalls(page: Page, { answers }: Scenario): Promise<void> {
  await page.route(SERVER_CALLS, (route) => {
    const { pathname } = new URL(route.request().url());
    const answer = answers[pathname];
    const headers = { "Access-Control-Allow-Origin": "*" };
    if (!answer) return route.fulfill({ status: 404, headers, json: {} });
    return route.fulfill({ status: answer.status, headers, json: answer.body });
  });
}

async function openScenario(page: Page, site: string, scenario: Scenario): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await answerCalls(page, scenario);
  await page.addInitScript(
    (entries) => {
      entries.forEach(([key, value]) => localStorage.setItem(key, value));
    },
    Object.entries(scenario.storage ?? {}),
  );
  await scenario.prepare?.(page);
  await page.goto(`${site}${scenario.path}`, { waitUntil: "load" });
  await page.waitForTimeout(SETTLE_MS);
  await scenario.act?.(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

export async function lookAt(
  browser: Browser,
  site: string,
  scenario: Scenario,
  width: number,
  outline: string,
): Promise<Look> {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`error: ${message.text()}`);
  });
  await openScenario(page, site, scenario);
  const pictures = await picturesOf(page, width);
  await page.evaluate(outline);
  const lines = await page.evaluate<string[]>("outline.outlinePage()");
  await context.close();
  return { pictures, outline: [...errors, ...lines] };
}
