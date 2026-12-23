import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import { devnetNode, otherNode } from "./devnetNode.ts";
import { liveInfo, liveNode } from "./liveNode.ts";
import type { Story } from "./liveNode.ts";
import {
  answerWith,
  CUSTOM_CALLS,
  DEVNET_CALLS,
  LIVE_CALLS,
  neverAnswer,
  refuseWith,
} from "./route.ts";
import { onDevnet, onLive, press } from "./see.ts";
import { MODEL, signature } from "./words.ts";

const STORIES: readonly Story[] = ["shared", "writing", "lane", "asked"];

const live = STORIES.map((story) =>
  onLive({ name: `explorer live ${story}`, path: "" }, liveNode(story)),
);

function down(name: string, path: string, prepare: (page: Page) => Promise<void>): Scenario {
  return { name: `explorer ${name}`, path: `/explorer/${path}`, answers: {}, prepare };
}

const troubled: Scenario[] = [
  down("live loading", "?network=live", (page) => neverAnswer(page, LIVE_CALLS)),
  down("devnet loading", "?network=devnet", (page) => neverAnswer(page, DEVNET_CALLS)),
  down("live down", "?network=live", (page) => refuseWith(page, LIVE_CALLS, 503)),
  down("fallback", "", async (page) => {
    await refuseWith(page, LIVE_CALLS, 503);
    await answerWith(page, DEVNET_CALLS, devnetNode());
  }),
  {
    ...down("server restarting", "?network=live", (page) =>
      refuseWith(page, LIVE_CALLS, 503, { error: "down" }),
    ),
    act: async (page: Page) => {
      await page.getByRole("button", { name: "Try again" }).click();
      await page.waitForTimeout(1500);
    },
  },
  down("devnet busy", "?network=devnet", (page) => refuseWith(page, DEVNET_CALLS, 429)),
];

function custom(name: string, script: ReturnType<typeof otherNode>): Scenario {
  return {
    name: `explorer ${name}`,
    path: "/explorer/",
    answers: {},
    storage: { "neuron-explorer-endpoint": "http://127.0.0.1:8899" },
    prepare: (page) => answerWith(page, CUSTOM_CALLS, script),
  };
}

const WAITING: readonly (readonly [string, string])[] = [
  ["block", "#/block/9"],
  ["transaction", `#/tx/${signature(1)}`],
  ["address", `#/address/${MODEL}`],
];

const waiting = WAITING.map(([name, hash]) =>
  down(`${name} loading`, `?network=devnet${hash}`, (page) => neverAnswer(page, DEVNET_CALLS)),
);

const quiet = onLive(
  { name: "explorer live no lines", path: "" },
  { ...liveNode("shared", { getBlocks: [] }), info: { ...liveInfo("shared"), turns: [] } },
);

const homes: Scenario[] = [
  onDevnet({ name: "explorer devnet home", path: "" }, devnetNode()),
  custom("custom with model", devnetNode()),
  custom("custom without model", otherNode()),
  custom("custom no blocks", otherNode({ getBlocks: [] })),
  custom("custom without getBlocks", otherNode({ getBlocks: undefined })),
];

async function search(page: Page): Promise<void> {
  await page.getByRole("searchbox").fill("hello");
  await page.getByRole("searchbox").press("Enter");
  await page.waitForTimeout(300);
}

const controls: Scenario[] = [
  onDevnet({ name: "explorer search refused", path: "", act: search }, devnetNode()),
  onDevnet(
    { name: "explorer endpoint panel", path: "", act: (page) => press(page, "Other…") },
    devnetNode(),
  ),
  onLive(
    {
      name: "explorer glossary lane",
      path: "",
      act: (page) => press(page, "How to read this explorer"),
    },
    liveNode("lane"),
  ),
  onDevnet(
    {
      name: "explorer glossary devnet",
      path: "",
      act: (page) => press(page, "How to read this explorer"),
    },
    devnetNode(),
  ),
];

export const overviews: readonly Scenario[] = [
  ...live,
  quiet,
  ...troubled,
  ...waiting,
  ...homes,
  ...controls,
];
