import type { Page } from "playwright-core";
import { announceWallets } from "../fakeBrowserWallets.ts";
import type { BrowserWallet } from "../fakeBrowserWallets.ts";
import type { Scenario } from "../scenario.ts";
import { ADDRESS, ASKS, GUESTS, hello, story } from "./storyEvents.ts";
import { fakeFeed } from "./storyFeed.ts";

export const REMEMBERED = { "neuron.wallet": "Testwallet", "neuron.wallet.address": ADDRESS };
export const WALLET: BrowserWallet = {
  name: "Testwallet",
  address: ADDRESS,
  connects: true,
  signing: "signs",
};

export const CHARACTER = {
  name: "Mia",
  about: "a shy cat who loves the moon",
  trait: "shy",
  type: "cat",
  love: "the moon",
};

export const profile = (changes: object = {}) => ({
  name: "Sam",
  character: CHARACTER,
  visit: { state: "idle", again: 0 },
  visits: 0,
  ...changes,
});

export const OPEN = [hello({ guests: GUESTS, asks: ASKS }), ...story(1, 3)];
export const ASKING = [hello({ asks: ASKS }), ...story(1, 3)];

export type Posts = Readonly<Record<string, readonly object[]>>;

async function answerPosts(page: Page, posts: Posts): Promise<void> {
  const sent: Record<string, number> = {};
  await page.route(/\/feed\/(ask|profile)$/, (route) => {
    const { pathname } = new URL(route.request().url());
    const count = sent[pathname] ?? 0;
    sent[pathname] = count + 1;
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    return route.fulfill({ status: 200, headers, json: posts[pathname]?.[count] ?? {} });
  });
}

type Reader = {
  readonly events?: readonly object[];
  readonly wallet?: Partial<BrowserWallet>;
  readonly found?: object;
  readonly posts?: Posts;
  readonly act?: Scenario["act"];
};

export function connected(name: string, reader: Reader): Scenario {
  const { events = OPEN, wallet = {}, found = { none: true }, posts = {}, act } = reader;
  return {
    name,
    path: "/story/",
    storage: REMEMBERED,
    answers: { "/feed/profile": { status: 200, body: found } },
    prepare: async (page) => {
      await fakeFeed(page, events);
      await announceWallets(page, [{ ...WALLET, ...wallet }]);
      await answerPosts(page, posts);
    },
    ...(act && { act }),
  };
}

export async function ask(page: Page, question: string): Promise<void> {
  await page.getByRole("textbox", { name: "Your question" }).fill(question);
  await page.getByRole("button", { name: "Sign and ask" }).click();
  await page.waitForTimeout(400);
}

export async function makeCharacter(page: Page, name: string): Promise<void> {
  await page.getByRole("textbox", { name: "Your character's name" }).fill(name);
  await page.getByRole("button", { name: "Add to the story" }).click();
  await page.waitForTimeout(400);
}
