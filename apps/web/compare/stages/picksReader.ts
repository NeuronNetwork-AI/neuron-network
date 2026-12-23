import type { Page } from "playwright-core";
import { announceWallets, answerPicks, ONE_WALLET } from "./picks.ts";
import type { PicksAnswers, WalletStage } from "./picks.ts";
import { ANSWERS } from "./picksLines.ts";

type Given = {
  readonly wallet?: WalletStage;
  readonly answers?: Partial<PicksAnswers>;
};

export const seen = (page: Page, words: string) => page.getByText(words).first().waitFor();
export const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

export async function arrive(
  page: Page,
  { wallet = ONE_WALLET, answers = {} }: Given,
): Promise<void> {
  await answerPicks(page, { ...ANSWERS, ...answers });
  await announceWallets(page, wallet);
}

export async function deal(page: Page, given: Given = {}): Promise<void> {
  await arrive(page, given);
  await press(page, "Connect wallet");
}

export async function mark(page: Page, count: number): Promise<void> {
  const picks = ["Good", "Not good", "Not sure"];
  for (let line = 0; line < count; line += 1) await press(page, picks[line % 3] ?? "Good");
}

export async function review(page: Page, given: Given = {}): Promise<void> {
  await deal(page, given);
  await mark(page, 10);
  await seen(page, "Picking as 7xKp…3fQz. Signing is free");
}

export async function sent(page: Page, given: Given, outcome: string): Promise<void> {
  await review(page, given);
  await press(page, "Sign and send");
  await seen(page, outcome);
}

export async function connectFromHeader(page: Page): Promise<void> {
  const menu = page.getByRole("button", { name: "Menu" });
  const isFolded = await menu.isVisible();
  if (isFolded) await menu.click();
  await page.getByRole("button", { name: "Connect a Solana wallet" }).click();
  if (isFolded) await menu.click();
}
