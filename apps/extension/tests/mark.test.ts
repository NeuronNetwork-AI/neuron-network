import assert from "node:assert/strict";
import test from "node:test";
import { markWhileAt } from "../src/mark.ts";

const CHECKED = "https://neuron.test/private/?checked=1";

async function markLeftOn(addressNow: string): Promise<string> {
  let mark = "";
  const action = { setBadgeText: async ({ text }: { text: string }) => void (mark = text), setTitle: async () => undefined };
  const tabs = { get: async () => ({ url: addressNow }) };
  Object.assign(globalThis, { chrome: { action, tabs } });
  await markWhileAt(CHECKED, 7);
  return mark;
}

test("a tab that moved on while it was being marked doesn't keep the mark", async () => {
  assert.equal(await markLeftOn(CHECKED), "✓");
  assert.equal(await markLeftOn("https://neuron.test/elsewhere"), "");
});
