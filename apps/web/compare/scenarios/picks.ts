import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import { ONE_WALLET } from "../stages/picks.ts";
import { DEALT, OPEN, OPENED } from "../stages/picksLines.ts";
import {
  arrive,
  connectFromHeader,
  deal,
  mark,
  press,
  review,
  seen,
  sent,
} from "../stages/picksReader.ts";

const NO_TIME_LIMIT = "delete AbortSignal.timeout";
const NO_SLOW_CALL_LINE =
  "const wait = setTimeout; window.setTimeout = (run, ms) => (ms === 4000 ? 0 : wait(run, ms));";

const scene = (name: string, act: (page: Page) => Promise<void>): Scenario => ({
  name: `picks ${name}`,
  path: "/picks/",
  answers: OPENED,
  act,
});

const info = (name: string, status: number, body: unknown): Scenario => ({
  name: `picks ${name}`,
  path: "/picks/",
  answers: { "/rpc/info": { status, body } },
});

export const scenarios: readonly Scenario[] = [
  scene("still checking", async (page) => {
    await page.addInitScript(NO_TIME_LIMIT);
    await page.addInitScript(NO_SLOW_CALL_LINE);
    await page.route("**/rpc/info", () => undefined);
    await page.reload();
    await seen(page, "Checking whether picks are open");
  }),
  info("closed", 200, {}),
  info("server failed", 500, {}),
  info("open with no readers yet", 200, { picks: { ...OPEN, sheets: 0, wallets: 0 } }),
  info("open", 200, { picks: OPEN }),
  scene("with no wallet", async (page) => {
    await press(page, "Connect wallet");
    await seen(page, "This browser has no Solana wallet.");
  }),
  scene("choosing a wallet", async (page) => {
    await deal(page, { wallet: { ...ONE_WALLET, names: ["Testwallet", "Other"] } });
    await seen(page, "Choose the wallet to pick with.");
  }),
  scene("wallet refused", async (page) => {
    await deal(page, { wallet: { ...ONE_WALLET, connects: false } });
    await seen(page, "The wallet didn't connect.");
  }),
  scene("connected from the header", async (page) => {
    await arrive(page, {});
    await connectFromHeader(page);
    await seen(page, "Picking as 7xKp…3fQz.");
  }),
  scene("getting lines", async (page) => {
    await page.evaluate(NO_TIME_LIMIT);
    await deal(page, { answers: { deal: ["never"] } });
    await seen(page, "Getting ten lines");
  }),
  scene("no lines dealt", async (page) => {
    const body = { error: "none", message: "There aren't ten new lines for you yet." };
    await deal(page, { answers: { deal: [{ status: 409, body }] } });
    await seen(page, "There aren't ten new lines for you yet.");
  }),
  scene("first line", async (page) => {
    await deal(page);
    await seen(page, "Line 1 of 10");
  }),
  scene("narration line", async (page) => {
    await deal(page);
    await mark(page, 1);
    await seen(page, "Line 2 of 10");
  }),
  scene("marking lines", async (page) => {
    await deal(page);
    await mark(page, 4);
    await press(page, "Back a line");
    await seen(page, "Line 4 of 10");
  }),
  scene("all ten marked", (page) => review(page)),
  scene("changing a marked line", async (page) => {
    await review(page);
    await press(page, "Line 3, Not sure. Change it.");
    await seen(page, "See all ten picks");
  }),
  scene("waiting for the signature", (page) =>
    sent(page, { wallet: { ...ONE_WALLET, signing: "waits" } }, "Approve the message"),
  ),
  scene("signing refused", (page) =>
    sent(page, { wallet: { ...ONE_WALLET, signing: "refuses" } }, "Nothing was sent"),
  ),
  scene("sent", (page) => sent(page, {}, "Your ten picks are in the public log")),
  scene("turned down", (page) => {
    const body = { error: "empty", message: "Mark at least one line good or not good." };
    return sent(page, { answers: { prepare: { status: 400, body } } }, body.message);
  }),
  scene("signed picks turned down", (page) => {
    const body = { error: "stale", message: "That took too long to sign. Send it again." };
    return sent(page, { answers: { submit: { status: 400, body } } }, body.message);
  }),
  scene("lines timed out", (page) => {
    const prepare = { status: 409, body: { error: "sheet" } };
    return sent(page, { answers: { prepare } }, "Those lines have timed out.");
  }),
  scene("no more lines after sending", async (page) => {
    const body = { error: "day", message: "You've read a lot of lines today." };
    await sent(page, { answers: { deal: [DEALT, { status: 429, body }] } }, "Your ten picks");
    await press(page, "Read ten more");
    await seen(page, body.message);
  }),
];
