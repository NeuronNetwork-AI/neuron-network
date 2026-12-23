import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import { check, ok, ONE, press, removeAndSee, scanned, scene, seen } from "./checkupReader.ts";
import type { Stage } from "./checkupReader.ts";
import { delegate, DELEGATES, TOKEN_ACCOUNT } from "./checkupReports.ts";

const QUICK_READS =
  "const wait = setTimeout; window.setTimeout = (run, ms) => wait(run, ms === 2000 ? 20 : ms);";
const BUTTON = "Remove 4 permissions";
const OPEN: Stage = { scan: scanned({ delegates: DELEGATES }), wallet: ONE, init: QUICK_READS };
const TWENTY_ONE = Array.from({ length: 21 }, (_, index) => delegate(index + 1));

const removal = (name: string, stage: Stage, words: string): Scenario =>
  scene(name, { ...OPEN, ...stage }, (page) => removeAndSee(page, BUTTON, words));

const connected = (name: string, stage: Stage, words: string): Scenario =>
  scene(name, { ...OPEN, ...stage }, async (page) => {
    await removeAndSee(page, BUTTON, words);
    await page.getByText(/^Check \S+, the wallet you have connected$/).waitFor();
  });

async function untickAll(page: Page): Promise<void> {
  await check(page);
  await seen(page, "Someone else can move your tokens");
  for (const box of await page.getByRole("checkbox").all()) await box.uncheck();
}

export const scenarios: readonly Scenario[] = [
  scene("nothing picked", OPEN, untickAll),
  scene("one picked", OPEN, async (page) => {
    await untickAll(page);
    await page.getByRole("checkbox").first().check();
    await seen(page, "Remove 1 permission");
  }),
  connected("asking", { wallet: { ...ONE, sending: "waits" } }, "Approve it in Testwallet."),
  connected("refused", { wallet: { ...ONE, sending: "refuses" } }, "You didn't approve it"),
  connected("expired", { wallet: { ...ONE, sending: "expires" } }, "expired before it was sent"),
  connected("failed", { wallet: { ...ONE, sending: "fails" } }, "It didn't go through"),
  connected("cannot send", { wallet: { ...ONE, sending: "cannot" } }, "can't send a transaction"),
  connected("another wallet", { wallet: { ...ONE, address: TOKEN_ACCOUNT } }, "Only So11…1112"),
  connected("blockhash down", { blockhash: { status: 502, body: {} } }, "It didn't go through"),
  connected(
    "waiting for Solana",
    { permissions: ok({ delegates: DELEGATES }), init: "" },
    "Sent. Waiting for Solana",
  ),
  connected("sent", {}, "Done. 4 permissions removed."),
  connected("partly removed", { permissions: ok({ delegates: [DELEGATES[0]] }) }, "3 of 4 removed"),
  scene("two transactions", { ...OPEN, scan: scanned({ delegates: TWENTY_ONE }) }, (page) =>
    removeAndSee(page, "Remove 21 permissions", "Done. 21 permissions removed."),
  ),
  removal("no wallet", { wallet: { ...ONE, names: [] } }, "then reload this page"),
  scene(
    "choosing a wallet to remove",
    { ...OPEN, wallet: { ...ONE, names: ["Testwallet", "Other"] } },
    async (page) => {
      await check(page);
      await press(page, BUTTON);
      await seen(page, "Pick the wallet to use.");
    },
  ),
];
