import { expect, test, vi } from "vite-plus/test";
import type { Slip } from "../../../../../packages/private-question/ask/index.ts";
import { ask, aQuestion } from "../../../../../packages/private-question/tests/a-question.ts";
import type { Hold } from "./hold.ts";
import type { LockedSlip } from "./shelf.ts";
import { waitingOn } from "./waiting.ts";

const DAY = 86_400_000;

async function aSlip(text: string): Promise<Slip> {
  const conversation = { kind: "text" as const, turns: [{ from: "user" as const, text }] };
  const { locked, answerKeys, sent } = await ask(aQuestion({ conversation }));
  return { key: "k".repeat(43), locked, answerKeys, sent };
}

function aBrowser() {
  const slips = new Map<string, LockedSlip>();
  const held = new Set<string>();
  const shelf = {
    all: async () => [...slips.values()],
    put: async (slip: LockedSlip) => slips.set(slip.id, slip),
    remove: async (id: string) => slips.delete(id),
  };
  const openTab = () => {
    const mine: string[] = [];
    const hold: Hold = async (id) => {
      if (held.has(id)) return null;
      held.add(id);
      mine.push(id);
      return () => held.delete(id);
    };
    const close = () => mine.forEach((id) => held.delete(id));
    return { ...waitingOn(shelf, hold), close };
  };
  return { slips, held, openTab };
}

async function leftIn({ openTab }: ReturnType<typeof aBrowser>, text: string) {
  const tab = openTab();
  const slip = await aSlip(text);
  await tab.newPlace().keep(slip);
  tab.close();
  return slip;
}

test("a question left in a tab that closed is found again, with the keys that open its answer", async () => {
  const browser = aBrowser();
  const slip = await leftIn(browser, "Is this rash serious?");

  const found = await browser.openTab().find();

  expect(found?.question).toBe("Is this rash serious?");
  expect(found?.slip).toEqual(slip);
});

test("what the browser keeps shows no words, and its key can't be read out", async () => {
  const browser = aBrowser();
  await leftIn(browser, "Is this rash serious?");
  const [kept] = browser.slips.values();

  expect(new TextDecoder().decode(kept?.locked)).not.toMatch(/rash/);
  await expect(crypto.subtle.exportKey("raw", kept?.key as CryptoKey)).rejects.toThrow();
});

test("a question another open tab is waiting for isn't offered", async () => {
  const browser = aBrowser();
  const waiting = browser.openTab();
  await waiting.newPlace().keep(await aSlip("Mine"));

  expect(await browser.openTab().find()).toBeNull();
  expect(browser.slips.size).toBe(1);
  waiting.close();
  expect((await browser.openTab().find())?.question).toBe("Mine");
});

test("a question is offered for a day, and then it is gone", async () => {
  const browser = aBrowser();
  await leftIn(browser, "Old");
  const left = [...browser.slips.values()][0]?.leftAt ?? 0;
  const now = vi.spyOn(Date, "now");

  now.mockReturnValue(left + DAY - 1);
  const tab = browser.openTab();
  expect((await tab.find())?.question).toBe("Old");
  tab.close();
  now.mockReturnValue(left + DAY);
  expect(await browser.openTab().find()).toBeNull();
  expect([browser.slips.size, browser.held.size]).toEqual([0, 0]);
});

test("one that can't be opened is thrown away, and the next one is offered", async () => {
  const browser = aBrowser();
  await leftIn(browser, "Damaged");
  const [damaged] = browser.slips.values();
  if (damaged) browser.slips.set(damaged.id, { ...damaged, locked: new ArrayBuffer(40) });
  await leftIn(browser, "Whole");

  expect((await browser.openTab().find())?.question).toBe("Whole");
  expect(browser.slips.size).toBe(1);
});

test("a question that is over leaves nothing behind", async () => {
  const browser = aBrowser();
  const place = browser.openTab().newPlace();
  await place.keep(await aSlip("Over"));
  await place.keep(await aSlip("Over"));
  expect([browser.slips.size, browser.held.size]).toEqual([1, 1]);

  await place.forget();

  expect([browser.slips.size, browser.held.size]).toEqual([0, 0]);
});
