import test from "node:test";
import assert from "node:assert/strict";
import { openDocsPage } from "./docs-page.ts";

function openWithRefusingClipboard() {
  const asked: string[] = [];
  const writeText = async (text: string) => {
    asked.push(text);
    throw new Error("refused");
  };
  const page = openDocsPage("/docs/quickstart.html", { globals: { navigator: { clipboard: { writeText } } } });
  return { page, asked, button: page.$(".prose button.copy") };
}

test("a refused clipboard tells the reader to select and copy", async () => {
  const { page, asked, button } = openWithRefusingClipboard();

  button.click();
  await page.settle();

  assert.deepEqual([asked.length, button.textContent], [1, "Select and copy"]);
});

test("the copy button reads Copy again a moment after a refusal", async () => {
  const { page, button } = openWithRefusingClipboard();
  button.click();

  await page.settle(1500);

  assert.equal(button.textContent, "Copy");
});
