import type { Page } from "playwright-core";
import { leaveOutSlowCallLine } from "../slowCallLine.ts";
import { fakeNode } from "../../src/explorer/testing/fakeNode.ts";
import type { NodeScript } from "../../src/explorer/testing/fakeNode.ts";

export const LIVE_CALLS = /^http:\/\/127\.0\.0\.1:4174\/rpc(\/info)?$/;
export const DEVNET_CALLS = /^https:\/\/api\.devnet\.solana\.com\//;
export const CUSTOM_CALLS = /^http:\/\/127\.0\.0\.1:8899\//;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
};

const FONTS_ARRIVE_MS = 600;
const NO_REFRESH =
  "const wait = setTimeout; window.setTimeout = (run, ms) => (ms === 3000 ? 0 : wait(run, ms));";

const afterFonts = () => new Promise((resolve) => setTimeout(resolve, FONTS_ARRIVE_MS));

export async function answerWith(page: Page, calls: RegExp, script: NodeScript): Promise<void> {
  const node = fakeNode(script);
  let isFirst = true;
  await page.addInitScript(NO_REFRESH);
  await page.route(calls, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (isFirst) {
      isFirst = false;
      await afterFonts();
    }
    const answer = await node(request.url(), { body: request.postData() ?? "" });
    const body = await answer.text();
    return route.fulfill({ status: answer.status, headers: CORS, body });
  });
}

export async function refuseWith(
  page: Page,
  calls: RegExp,
  status: number,
  json: object = {},
): Promise<void> {
  await page.route(calls, async (route) => {
    await afterFonts();
    return route.fulfill({ status, headers: CORS, json });
  });
}

export async function neverAnswer(page: Page, calls: RegExp): Promise<void> {
  await leaveOutSlowCallLine(page);
  await page.route(calls, () => undefined);
}
