import type { Page } from "playwright-core";
import { leaveOutSlowCallLine } from "../slowCallLine.ts";

export async function connectWallet(page: Page, refusesToSign = false): Promise<void> {
  await page.evaluate((refuses) => {
    const wallet = {
      name: "Testwallet",
      features: {
        "standard:connect": {
          connect: async () => ({
            accounts: [{ address: "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz" }],
          }),
        },
        "solana:signMessage": {
          signMessage: async ({ message }: { message: Uint8Array }) => {
            if (refuses) throw new Error("User rejected the request");
            return [{ signedMessage: message, signature: new Uint8Array([9, 8, 7]) }];
          },
        },
      },
    };
    const detail = (registry: { register: (...wallets: object[]) => void }) =>
      registry.register(wallet);
    window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail }));
  }, refusesToSign);
  const menu = page.getByRole("button", { name: "Menu" });
  const isNarrow = await menu.isVisible();
  if (isNarrow) await menu.click();
  await page.getByRole("button", { name: "Connect a Solana wallet" }).click();
  if (isNarrow) await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
}

export async function linkMachine(page: Page, refusesToSign = false): Promise<void> {
  await connectWallet(page, refusesToSign);
  await page.getByLabel("Your machine's address").fill("  AbcdEFGHijklMNOPqrstUVWXyz123456  ");
  await page.getByRole("button", { name: "Sign and show the command" }).click();
  await page.waitForTimeout(500);
}

export async function checkStatus(page: Page): Promise<void> {
  await page.getByLabel("Has a machine been let in? Its address:").fill("MachineKey111");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await page.waitForTimeout(500);
}

export async function openRow(page: Page, row: number): Promise<void> {
  await page
    .getByTitle(/: see its numbers$/)
    .nth(row)
    .click();
}

export async function join(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Join the network" }).first().click();
}

export async function loadForever(page: Page): Promise<void> {
  await leaveOutSlowCallLine(page);
  await page.route("**/feed/**", () => undefined);
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(900);
}

export async function openQuestions(page: Page): Promise<void> {
  const questions = await page.locator(".faq summary").all();
  for (const question of questions) await question.click();
}

export async function rescanAfterResize(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await page.waitForTimeout(400);
}
