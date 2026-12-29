import assert from "node:assert/strict";
import test from "node:test";

const SITE = "https://neuron.test";
const CHECK = "chrome-extension://neuron/check.html?page=/private/";
const CHECKED = `${SITE}/private/?checked=1`;
const TAB = 7;

type Moved = (tab: number, change: { url: string }) => void;

function aChromeSlowToReadTheListOnce() {
  const seen = { mark: "", shown: 0, sentTo: "", moved: (() => undefined) as Moved };
  const kept: Record<string, string> = { [`opening:${TAB}`]: CHECKED };
  const waits = [60, 0];
  const list = { site: SITE, version: 1, versions: {}, removed: [] };
  globalThis.fetch = async () => {
    await new Promise((resolve) => setTimeout(resolve, waits.shift()));
    return Response.json(list);
  };
  const chrome = {
    action: { setBadgeText: async ({ text }: { text: string }) => void (seen.mark = text), setTitle: async () => void (seen.shown += 1), setBadgeBackgroundColor: async () => undefined },
    declarativeNetRequest: { getSessionRules: async () => [], updateSessionRules: async () => undefined },
    runtime: { getURL: (page: string) => `chrome-extension://neuron/${page}` },
    storage: { session: { get: async (place: string) => ({ [place]: kept[place] }), remove: async (place: string) => void delete kept[place] } },
    tabs: { get: async () => ({ url: CHECKED }), update: async (_: number, { url }: { url: string }) => void (seen.sentTo = url), onUpdated: { addListener: (listener: Moved) => void (seen.moved = listener) } },
  };
  Object.assign(globalThis, { chrome });
  return seen;
}

test("a tab that moves twice quickly ends with the mark of where it is, also when the earlier move takes longer", { timeout: 10_000 }, async () => {
  const seen = aChromeSlowToReadTheListOnce();
  await import("../src/background.ts");

  seen.moved(TAB, { url: CHECK });
  seen.moved(TAB, { url: CHECKED });
  while (seen.shown < 2) await new Promise((resolve) => setTimeout(resolve, 5));

  assert.deepEqual([seen.mark, seen.sentTo], ["✓", ""]);
});
