import type { Page, Route } from "playwright-core";
import type { Answer, Scenario } from "../scenario.ts";
import { EMPTY_REPORT, OWNER } from "./checkupReports.ts";
import { announceCheckupWallets } from "./checkupWallet.ts";
import type { CheckupWallet } from "./checkupWallet.ts";

export const ONE: CheckupWallet = {
  names: ["Testwallet"],
  address: OWNER,
  connects: true,
  sending: "sends",
};

export type Served = Answer | "never";

export type Stage = {
  readonly scan?: Served;
  readonly permissions?: Answer;
  readonly blockhash?: Answer;
  readonly wallet?: CheckupWallet;
  readonly init?: string;
};

export const ok = (body: unknown): Answer => ({ status: 200, body });

export const scanned = (changes: object): Answer => ok({ ...EMPTY_REPORT, ...changes });

const CALL = /\/checkup\/(scan|permissions|blockhash)$/;

async function serve(page: Page, stage: Stage): Promise<void> {
  const answers: Readonly<Record<string, Served>> = {
    scan: stage.scan ?? scanned({}),
    permissions: stage.permissions ?? ok({ delegates: [] }),
    blockhash: stage.blockhash ?? ok({ blockhash: "11111111111111111111111111111111" }),
  };
  await page.route(CALL, (route: Route) => {
    const answer = answers[route.request().url().split("/").pop() ?? ""];
    if (!answer || answer === "never") return undefined;
    const headers = { "Access-Control-Allow-Origin": "*" };
    return route.fulfill({ status: answer.status, headers, json: answer.body });
  });
}

export const scene = (
  name: string,
  stage: Stage,
  act: (page: Page) => Promise<void>,
): Scenario => ({
  name: `checkup ${name}`,
  path: "/checkup/",
  answers: {},
  prepare: async (page) => {
    await serve(page, stage);
    if (stage.init) await page.addInitScript(stage.init);
    if (stage.wallet) await announceCheckupWallets(page, stage.wallet);
  },
  act,
});

export const seen = (page: Page, words: string) => page.getByText(words).first().waitFor();

export const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

export async function check(page: Page, typed: string = OWNER): Promise<void> {
  await page.getByLabel("Solana address").fill(typed);
  await press(page, "Check");
}

export async function checkAndSee(page: Page, words: string): Promise<void> {
  await check(page);
  await seen(page, words);
}

export async function removeAndSee(page: Page, button: string, words: string): Promise<void> {
  await check(page);
  await press(page, button);
  await seen(page, words);
}
