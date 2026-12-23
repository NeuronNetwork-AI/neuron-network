import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import { ADDRESS, FREE, HELD } from "./terminalData.ts";
import { press, pressIfShown, scene, WALLET } from "./terminalScene.ts";
import type { Scene } from "./terminalScene.ts";

const NOW_MS = Date.parse("2026-12-23T12:00:00Z");
const SIGN = { status: 200, body: { sign: "Neuron Network: sign in as a NEURON holder" } };
const PASS = { pass: "p1", wallet: ADDRESS, until: NOW_MS + 3_600_000, minUsd: 50 };
const PASSED = { status: 200, body: PASS };
const NONE = { status: 200, body: { none: true, message: "This wallet holds no NEURON." } };
const MODELS = [FREE, HELD];

async function choose(page: Page): Promise<void> {
  await pressIfShown(page, 'button[aria-controls="models-menu"]');
  await page.getByRole("menuitemradio", { name: /Qwen3 4B/ }).click();
  await page.waitForTimeout(1800);
}

function holder(name: string, shown: Scene): Scenario {
  return scene(name, { models: MODELS, act: choose, wallets: [WALLET], ...shown });
}

export const holderScenes: readonly Scenario[] = [
  holder("holder with no wallet", { wallets: [] }),
  holder("holder choosing", { wallets: [WALLET, { ...WALLET, name: "Otherwallet" }] }),
  holder("holder signing", {
    wallets: [{ ...WALLET, signing: "never-answers" }],
    holder: [SIGN],
    act: async (page) => {
      await choose(page);
      await press(page, "T Testwallet");
    },
  }),
  holder("holder refused", {
    wallets: [{ ...WALLET, signing: "refuses" }],
    holder: [SIGN],
    act: async (page) => {
      await choose(page);
      await press(page, "T Testwallet");
    },
  }),
  holder("holder wallet that does not connect", {
    wallets: [{ ...WALLET, connects: false }],
    act: async (page) => {
      await choose(page);
      await press(page, "T Testwallet");
    },
  }),
  holder("holder with not enough", {
    holder: [SIGN, NONE],
    act: async (page) => {
      await choose(page);
      await press(page, "T Testwallet");
    },
  }),
  holder("holder passed", {
    holder: [SIGN, PASSED],
    act: async (page) => {
      await choose(page);
      await press(page, "T Testwallet");
    },
  }),
  holder("holder signed in already", {
    tab: { "neuron.cli.pass": JSON.stringify(PASS) },
    act: (page) => pressIfShown(page, 'button[aria-label="Open the menu"]'),
  }),
  holder("holder disconnected", {
    tab: { "neuron.cli.pass": JSON.stringify(PASS) },
    act: async (page) => {
      await page.getByRole("textbox").fill("/wallet ");
      await page.getByRole("textbox").press("Enter");
      await page.waitForTimeout(600);
    },
  }),
];
