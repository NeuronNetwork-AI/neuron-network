import type { Page } from "playwright-core";
import { announceWallets } from "../fakeBrowserWallets.ts";
import type { BrowserWallet } from "../fakeBrowserWallets.ts";
import type { Scenario } from "../scenario.ts";
import { ADDRESS, status, STORY } from "./terminalData.ts";
import { fakeChatStream, serve } from "./terminalServer.ts";
import type { Served } from "./terminalServer.ts";

export type Scene = Served & {
  readonly events?: readonly object[];
  readonly models?: readonly object[];
  readonly local?: Readonly<Record<string, string>>;
  readonly tab?: Readonly<Record<string, string>>;
  readonly wallets?: readonly BrowserWallet[];
  readonly act?: (page: Page) => Promise<void>;
};

export const WALLET: BrowserWallet = {
  name: "Testwallet",
  address: ADDRESS,
  connects: true,
  signing: "signs",
};

async function prepare(page: Page, scene: Scene): Promise<void> {
  const chat = scene.chat ?? { status: 200, body: status(...(scene.models ?? [])) };
  await serve(page, { ...scene, chat });
  await fakeChatStream(page, scene.events ?? []);
  await announceWallets(page, scene.wallets ?? []);
  await page.addInitScript(
    (entries) => entries.forEach(([key, value]) => sessionStorage.setItem(key, value)),
    Object.entries(scene.tab ?? {}),
  );
}

export function scene(name: string, shown: Scene = {}): Scenario {
  const { act, local } = shown;
  return {
    name: `terminal ${name}`,
    path: "/terminal/",
    answers: { "/rpc/info": { status: 200, body: STORY } },
    ...(local && { storage: local }),
    prepare: (page) => prepare(page, shown),
    ...(act && { act }),
  };
}

export const box = (page: Page) =>
  page.getByRole("textbox", { name: "Message to the model, or a command" });

export async function say(page: Page, text: string): Promise<void> {
  await box(page).fill(text);
  await box(page).press("Enter");
  await page.waitForTimeout(600);
}

export async function pressIfShown(page: Page, selector: string): Promise<void> {
  const found = page.locator(`${selector}:visible`).first();
  if ((await found.count()) === 0) return;
  await found.click();
  await page.waitForTimeout(400);
}

export async function press(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name, exact: true }).first().click();
  await page.waitForTimeout(500);
}
