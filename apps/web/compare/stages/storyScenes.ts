import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import { CHAPTER, end, hello, MIA, OTHER, READERS, story, turn } from "./storyEvents.ts";
import { drop, fakeFeed, restAtNewest, send, unreachableFeed } from "./storyFeed.ts";

const NEVER_GIVES_UP =
  "const wait = setTimeout; window.setTimeout = (run, ms) => (ms === 1500 ? 0 : wait(run, ms));";

const live = (
  name: string,
  events: readonly object[],
  act?: (page: Page) => Promise<void>,
): Scenario => ({
  name: `story ${name}`,
  path: "/story/",
  answers: {},
  prepare: (page) => fakeFeed(page, events),
  ...(act && { act }),
});

const replayed = (name: string, path: string): Scenario => ({
  act: restAtNewest,
  name: `story ${name}`,
  path,
  answers: {},
  prepare: unreachableFeed,
});

const LINES = [hello(), ...story(1, 3), CHAPTER, ...story(4, 2)];
const ARRIVES = { ...MIA, step: "arrives" };
const ASKED = { id: "q1", by: OTHER, text: "Who lit the lantern?" };

async function scrollUp(page: Page): Promise<void> {
  await page.getByRole("log").hover();
  await page.mouse.wheel(0, -5000);
  await page.waitForTimeout(300);
  await send(page, ...story(13, 3));
}

const written: readonly Scenario[] = [
  live("live with lines", LINES),
  live("line being written", [
    ...LINES,
    turn(9),
    { type: "work", n: 9, txs: 214, phase: "writing" },
    { type: "text", n: 9, text: '  Look up there" and more' },
  ]),
  live(
    "line being read for",
    [...LINES, turn(9, "narrator"), { type: "work", n: 9, txs: 12, phase: "reading" }],
    restAtNewest,
  ),
  live(
    "lines that came to nothing",
    [
      ...LINES,
      turn(9),
      { type: "pass", n: 9, who: "lily" },
      turn(10, "ben"),
      { type: "skip", n: 10, who: "ben" },
      turn(11, "max"),
      { type: "work", n: 11, txs: 30 },
      { type: "retry", n: 11 },
    ],
    restAtNewest,
  ),
  live("likes and a new chain", [
    ...LINES,
    { type: "cast", cast: [{ id: "ben", persona: "Ben built boats.", traits: ["boats"] }] },
    { ...hello(), type: "chain", chain: 4, reason: "update", kept: true },
    { ...hello(), type: "chain", chain: 5 },
  ]),
  live(
    "a question and its answer",
    [
      ...LINES,
      turn(9, "ben", { ask: ASKED }),
      end(9, "ben", { ask: ASKED, answerSlot: 4321 }),
      turn(10, "narrator", { ask: { ...ASKED, id: "q2", text: "Let it snow." } }),
    ],
    restAtNewest,
  ),
  live("readers characters", [
    hello({ readers: READERS }),
    ...story(1, 2),
    turn(9, "guest", { name: "Mia", guest: ARRIVES }),
  ]),
  live("details on", LINES, async (page) => {
    await page.getByText("How each line was made").click();
    await page.waitForTimeout(300);
  }),
  live("scrolled up with new lines", [hello(), ...story(1, 12)], scrollUp),
  live("following new lines", [hello(), ...story(1, 12)], (page) => send(page, ...story(13, 3))),
  live("reconnecting", LINES, drop),
  live("updating", LINES, async (page) => {
    await send(page, { type: "pause" });
    await drop(page);
  }),
];

const unheard: readonly Scenario[] = [
  {
    name: "story connecting",
    path: "/story/",
    answers: {},
    prepare: async (page) => {
      await page.addInitScript(NEVER_GIVES_UP);
      await fakeFeed(page, []);
    },
  },
  replayed("replaying the recording", "/story/"),
  replayed("replay asked for a character", "/story/#character"),
  {
    act: async (page) => {
      await page.evaluate(() => void dispatchEvent(new Event("resize")));
      await page.waitForTimeout(200);
    },
    name: "story with nothing available",
    path: "/story/",
    answers: {},
    prepare: async (page) => {
      await unreachableFeed(page);
      await page.route(/recorded\.json/, (route) =>
        route.fulfill({ status: 200, contentType: "text/html", body: "<html>" }),
      );
    },
  },
];

export const feedScenes: readonly Scenario[] = [...written, ...unheard];
