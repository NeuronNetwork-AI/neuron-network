import { after, moving, scrolledThrough, steady } from "../home/motion.ts";
import { hearStory, silentStory } from "../home/story.ts";
import {
  enter,
  leaveOutClosedForm,
  settled,
  missing,
  openMenu,
  reads,
  returning,
  scrollTo,
  withoutWebGl,
} from "../home/visit.ts";
import type { Scenario } from "../scenario.ts";

type Visit = Pick<Scenario, "prepare" | "act" | "storage">;

const both =
  (...steps: readonly NonNullable<Scenario["prepare"]>[]): NonNullable<Scenario["prepare"]> =>
  async (page) => {
    for (const run of steps) await run(page);
  };

const home = (name: string, { prepare, act, ...visit }: Visit): Scenario => ({
  name: `home ${name}`,
  path: "/",
  drawsWithoutGpu: true,
  answers: {},
  prepare: prepare ? both(steady, prepare) : steady,
  act: both(...(act ? [act] : []), settled, leaveOutClosedForm),
  ...visit,
});

const readStory: NonNullable<Scenario["act"]> = async (page) => {
  await scrollTo("#live-sec")(page);
  await reads(".stage__note", "1,203")(page);
};

const SECTIONS = ["#live-sec", "#neuron", ".sec--checkup", "#proof", "#follow", "#faq"];

const ZOOM_MOMENTS = [
  ["model", 0.02],
  ["chain", 0.44],
  ["block", 0.6],
  ["step", 0.72],
  ["math", 0.93],
  ["neuron to chain", 0.33],
  ["block to step", 0.674],
] as const;

export const scenarios: readonly Scenario[] = [
  home("entry screen", {}),
  home("after enter", { act: enter }),
  home("returning visitor", { prepare: returning }),
  home("story live", { prepare: both(returning, hearStory(true)), act: readStory }),
  home("story live on the entry screen", {
    prepare: hearStory(true),
    act: reads(".intro__hud--br", "1,203"),
  }),
  home("story silent", {
    prepare: both(returning, silentStory),
    act: (page) => page.waitForTimeout(10_500),
  }),
  home("characters off", { prepare: returning, storage: { "nn-characters": "off" } }),
  home("story takes no characters", {
    prepare: both(returning, hearStory(false)),
    act: readStory,
  }),
  ...SECTIONS.map((section) =>
    home(`at ${section.slice(1)}`, { prepare: returning, act: scrollTo(section) }),
  ),
  home("menu", { prepare: returning, act: openMenu }),
  home("without webgl", { prepare: both(returning, withoutWebGl) }),
  home("without webgl on the entry screen", { prepare: withoutWebGl }),
  home("points missing", {
    prepare: missing("neuron-points.bin"),
    act: (page) => page.waitForTimeout(6_000),
  }),
  home("zoom data missing", { prepare: missing("zoom-data.json") }),
  home("neuron forming", { prepare: moving, act: after(1_200) }),
  home("neuron resting", { prepare: moving, act: after(4_000) }),
  home("neuron firing", { prepare: moving, act: after(6_100) }),
  ...ZOOM_MOMENTS.map(([name, share]) =>
    home(`zoom ${name}`, { prepare: both(returning, moving), act: scrolledThrough(share) }),
  ),
];
