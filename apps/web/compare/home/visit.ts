import type { Page } from "playwright-core";

export async function returning(page: Page): Promise<void> {
  await page.addInitScript(() => sessionStorage.setItem("nn-entered", "1"));
}

export async function withoutWebGl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = Reflect.get(HTMLCanvasElement.prototype, "getContext");
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value(this: HTMLCanvasElement, kind: string, options?: object) {
        return kind === "webgl2" ? null : Reflect.apply(real, this, [kind, options]);
      },
    });
  });
}

export function missing(file: string) {
  return async (page: Page): Promise<void> => {
    await returning(page);
    await page.route(`**/brand/${file}`, (route) => route.fulfill({ status: 404, body: "" }));
  };
}

export async function openMenu(page: Page): Promise<void> {
  const menu = page.getByRole("button", { name: "Menu" });
  if (await menu.isVisible()) await menu.click();
  await page.waitForTimeout(500);
}

export function scrollTo(selector: string) {
  return async (page: Page): Promise<void> => {
    await page.evaluate((target) => {
      document.querySelector(target)?.scrollIntoView({ behavior: "instant" });
    }, selector);
    await page.waitForTimeout(1_000);
  };
}

export async function enter(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Enter" }).click();
  await page.waitForTimeout(1_500);
}

async function stoppedChanging(page: Page): Promise<void> {
  let last = await page.screenshot({ animations: "disabled" });
  for (let look = 0; look < 20; look += 1) {
    await page.waitForTimeout(700);
    const next = await page.screenshot({ animations: "disabled" });
    if (next.equals(last)) return;
    last = next;
  }
}

export async function settled(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    const images = [...document.images];
    images.forEach((image) => (image.loading = "eager"));
    await Promise.allSettled(images.map((image) => image.decode()));
  });
  await stoppedChanging(page);
}

export async function leaveOutClosedForm(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll('[data-follow="open"]').forEach((part) => part.remove());
  });
}

export function reads(selector: string, text: string) {
  return async (page: Page): Promise<void> => {
    await page.locator(selector).filter({ hasText: text }).waitFor({ state: "attached" });
  };
}
