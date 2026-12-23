import type { Page } from "playwright-core";
import { announceWallets } from "../fakeBrowserWallets.ts";
import type { Scenario } from "../scenario.ts";
import { ASKS, end, GUESTS, hello, turn } from "./storyEvents.ts";
import { fakeFeed, repaint, restAtNewest, send } from "./storyFeed.ts";
import {
  ask,
  ASKING,
  CHARACTER,
  connected,
  makeCharacter,
  OPEN,
  profile,
  WALLET,
} from "./storyReader.ts";

const connect = async (page: Page) => {
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  await page.waitForTimeout(400);
};

const visitor = (
  name: string,
  events: readonly object[],
  wallets: number | null,
  act?: (page: Page) => Promise<void>,
  connects = true,
): Scenario => ({
  name: `story ${name}`,
  path: "/story/",
  answers: {},
  prepare: async (page) => {
    await fakeFeed(page, events);
    const all = [WALLET, { ...WALLET, name: "Other wallet" }].slice(0, wallets ?? 0);
    await announceWallets(
      page,
      all.map((wallet) => ({ ...wallet, connects })),
    );
  },
  ...(act && { act }),
});

const closed: readonly Scenario[] = [
  visitor("open to a visitor", OPEN, 1),
  visitor("open to questions only", ASKING, 1),
  visitor("with no wallet", OPEN, 0, connect),
  visitor("choosing a wallet", OPEN, 2, connect),
  visitor("wallet refused", OPEN, 1, connect, false),
];

const TO_SIGN = { sign: "Neuron Network: sign this" };
const DOWN = { message: "A lot of characters are waiting. Try again in a few minutes." };
const WAITING = profile({ visit: { state: "waiting", ahead: 2, wait: 120 } });
const SAID = [{ who: "Mia", line: "I like it here." }];
const SHARE = { path: "/feed/share/x/1", text: "Mia came in" };

const characters: readonly Scenario[] = [
  connected("story making a character", {}),
  connected("story character with no name", {
    act: async (page) => {
      await page.getByRole("button", { name: "Add to the story" }).click();
    },
  }),
  connected("story character signing", {
    wallet: { signing: "never-answers" },
    posts: { "/feed/profile": [TO_SIGN] },
    act: (page) => makeCharacter(page, "Mia"),
  }),
  connected("story character signing refused", {
    wallet: { signing: "refuses" },
    posts: { "/feed/profile": [TO_SIGN] },
    act: async (page) => {
      await makeCharacter(page, "Mia");
      await repaint(page);
    },
  }),
  connected("story character turned down", {
    posts: { "/feed/profile": [DOWN] },
    act: (page) => makeCharacter(page, "Mia"),
  }),
  connected("story character sent", {
    posts: { "/feed/profile": [TO_SIGN, { ok: true, profile: WAITING }] },
    act: (page) => makeCharacter(page, "Mia"),
  }),
  connected("story character at home", { found: profile() }),
  connected("story character just back", {
    found: profile({
      visits: 1,
      visit: { state: "idle", again: 600, lines: SAID, was: "Mia" },
      share: SHARE,
    }),
  }),
  connected("story character staying", {
    found: profile({ visit: { state: "now", staying: true, lines: SAID } }),
  }),
  connected("story character arriving", { found: profile({ visit: { state: "now" } }) }),
  connected("story character in line", { found: WAITING }),
  connected("story changing a character", {
    found: profile({ character: CHARACTER, visit: { state: "now", staying: true } }),
    act: async (page) => {
      await page.getByRole("button", { name: "Change your character" }).click();
    },
  }),
];

async function answered(page: Page): Promise<void> {
  await ask(page, "Who lit it?");
  const mine = { id: "q1", by: WALLET.address, text: "Who lit it?" };
  await send(page, turn(9, "lily", { ask: mine }), end(9, "lily", { ask: mine }));
  await restAtNewest(page);
}

const asking = (name: string, posts: readonly object[], act = answered): Scenario =>
  connected(`story ${name}`, { events: ASKING, posts: { "/feed/ask": posts }, act });

const TAKEN = { ok: true, id: "q1", to: "lily", ahead: 0 };

const questions: readonly Scenario[] = [
  connected("story asking", { events: ASKING }),
  connected("story asking instead", {
    events: [hello({ guests: GUESTS, asks: ASKS })],
    act: async (page) => {
      await page.getByRole("button", { name: "Ask the cast a question" }).click();
    },
  }),
  asking("empty question", [], (page) => ask(page, "  ")),
  asking("question sent", [TO_SIGN, { ...TAKEN, ahead: 2 }], (page) => ask(page, "Who lit it?")),
  asking("question answered", [TO_SIGN, TAKEN]),
  asking("question turned down", [{ message: "You can ask again in 3 minutes." }], (page) =>
    ask(page, "Who lit it?"),
  ),
  connected("story question signing refused", {
    events: ASKING,
    wallet: { signing: "refuses" },
    posts: { "/feed/ask": [TO_SIGN] },
    act: (page) => ask(page, "Who lit it?"),
  }),
  connected("story after disconnecting", {
    act: async (page) => {
      await page.getByRole("button", { name: "Disconnect" }).click();
      await page.waitForTimeout(300);
    },
  }),
];

export const takingPartScenes: readonly Scenario[] = [...closed, ...characters, ...questions];
