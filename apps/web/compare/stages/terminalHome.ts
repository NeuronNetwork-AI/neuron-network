import type { Scenario } from "../scenario.ts";
import { FREE, HELD, RECENTS, SECOND } from "./terminalData.ts";
import { box, press, pressIfShown, scene } from "./terminalScene.ts";

const RECENT_LIST = { "neuron.cli.recents": RECENTS };
const PICK = 'button[aria-controls="models-menu"]';
const WITH_HELD = [FREE, SECOND, HELD];

export const homeScenes: readonly Scenario[] = [
  scene("opening", { chat: "never" }),
  scene("closed", { chat: { status: 404, body: {} } }),
  scene("down", { chat: "down" }),
  scene("home"),
  scene("home with no model", { chat: { status: 200, body: { models: [] } } }),
  scene("home with recents", { local: RECENT_LIST }),
  scene("home with a holders' model", { models: WITH_HELD }),
  scene("models menu", {
    models: WITH_HELD,
    act: (page) => pressIfShown(page, PICK),
  }),
  scene("model chosen", {
    act: async (page) => {
      await pressIfShown(page, PICK);
      await page.getByRole("menuitemradio", { name: /Qwen/ }).click();
      await page.waitForTimeout(400);
    },
  }),
  scene("drawer on a phone", {
    local: RECENT_LIST,
    models: WITH_HELD,
    act: (page) => pressIfShown(page, 'button[aria-label="Open the menu"]'),
  }),
  scene("menu folded", { local: { ...RECENT_LIST, "neuron.cli.rail": "1" }, models: WITH_HELD }),
  scene("menu folded by the button", {
    act: (page) => pressIfShown(page, 'button[aria-label="Hide the menu"]'),
  }),
  scene("commands open", { act: (page) => press(page, "Commands") }),
  scene("commands narrowed", { act: (page) => box(page).fill("/c") }),
  scene("help", {
    act: async (page) => {
      await box(page).fill("/help ");
      await box(page).press("Enter");
      await page.waitForTimeout(600);
    },
  }),
];
