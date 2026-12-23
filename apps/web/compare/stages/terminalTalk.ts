import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import { hello, now, RECENTS, reply, turn } from "./terminalData.ts";
import { box, press, say, scene } from "./terminalScene.ts";
import type { Scene } from "./terminalScene.ts";
import { send } from "./terminalServer.ts";

const SENT = { status: 200, body: { chat: "c1", turn: 1 } };
const RECENT_LIST = { "neuron.cli.recents": RECENTS };
const DONE = hello({ turns: [turn(1)] });

function talk(name: string, shown: Scene, after?: (page: Page) => Promise<void>): Scenario {
  return scene(name, {
    posts: [SENT],
    ...shown,
    act: async (page) => {
      await say(page, "What is a blockchain?");
      await after?.(page);
    },
  });
}

const recent = (name: string, events: readonly object[]) =>
  scene(name, {
    events,
    local: RECENT_LIST,
    act: async (page) => {
      const title = "Write a poem about the ocean, and make it a long one with many verses";
      const item = page.getByRole("button", { name: title });
      if (!(await item.isVisible())) await press(page, "Open the menu");
      await item.click();
      await page.waitForTimeout(700);
    },
  });

export const talkScenes: readonly Scenario[] = [
  talk("waiting", { events: [now("waiting", "", 2)] }),
  talk("reading", { events: [now("reading")] }, (page) =>
    send(page, { type: "work", turn: 1, sent: 12, writing: false }),
  ),
  talk("writing", { events: [now("writing", "  A blockchain is a record that")] }),
  talk("finished", { events: [DONE] }),
  talk("cut short with less remembered", { events: [now("reading")] }, (page) =>
    send(
      page,
      { type: "start", turn: 1, kept: 2, of: 5 },
      { type: "end", turn: 1, ...reply({ ended: "limit" }) },
    ),
  ),
  talk("full conversation", { events: [hello({ turns: [turn(1, { ended: "full" })] })] }),
  talk("failed", { events: [now("reading")] }, (page) =>
    send(page, { type: "error", turn: 1, message: "The chain didn't finish this reply." }),
  ),
  talk("stopped", {
    posts: [{ status: 503, body: { error: "stopped", message: "The terminal has stopped." } }],
  }),
  talk("closed by the server", { events: [DONE] }, (page) =>
    send(page, { type: "closed", message: "This conversation ended to make room for new ones." }),
  ),
  talk(
    "asked again",
    { events: [DONE], posts: [SENT, { ...SENT, body: { chat: "c1", turn: 2 } }] },
    (page) => press(page, "Ask again"),
  ),
  talk("new conversation", { events: [DONE] }, async (page) => {
    await say(page, "/new");
  }),
  talk("session", { events: [DONE] }, (page) => say(page, "/session ")),
  talk("unknown command", { events: [DONE] }, (page) => say(page, "/dance")),
  scene("too long", {
    act: async (page) => {
      await say(page, "a".repeat(501));
      await box(page).blur();
    },
  }),
  recent("recent read again", []),
  recent("recent the server forgot", [{ type: "gone" }]),
  scene("tab bringing back its conversation", { tab: { "neuron.cli.chat": "c1" } }),
  scene("tab brought back", { tab: { "neuron.cli.chat": "c1" }, events: [DONE] }),
  scene("tab forgotten", { tab: { "neuron.cli.chat": "c1" }, events: [{ type: "gone" }] }),
  talk("receipt open", { events: [DONE] }, async (page) => {
    await page.getByRole("button", { name: /On chain/ }).click();
    await page.waitForTimeout(400);
  }),
  talk(
    "receipt of a node with builders",
    { events: [hello({ turns: [turn(1, { answerSlot: 4321 })] })] },
    async (page) => {
      await page.getByRole("button", { name: /On chain/ }).click();
      await page.getByText("For builders").click();
      await page.waitForTimeout(400);
    },
  ),
];
