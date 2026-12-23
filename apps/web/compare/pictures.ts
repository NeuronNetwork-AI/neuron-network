import type { Page } from "playwright-core";

const TALLEST_RELIABLE_PICTURE = 8_000;

export async function picturesOf(page: Page, width: number): Promise<Buffer[]> {
  const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  const pictures: Buffer[] = [];
  for (let y = 0; y < pageHeight; y += TALLEST_RELIABLE_PICTURE) {
    const height = Math.min(TALLEST_RELIABLE_PICTURE, pageHeight - y);
    const clip = { x: 0, y, width, height };
    pictures.push(await page.screenshot({ fullPage: true, animations: "disabled", clip }));
  }
  return pictures;
}
