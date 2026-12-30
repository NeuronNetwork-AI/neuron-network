import { expect, test } from "vite-plus/test";
import type { Profile, Visit } from "./profile.ts";
import { whereabouts } from "./whereabouts.ts";

function profile(visit: Visit, visits = 1): Profile {
  return {
    wallet: "w",
    name: null,
    since: null,
    character: { name: "Mia", about: "a shy cat", trait: "shy", type: "cat", love: "rain" },
    visit,
    counts: { visits, said: 0, asked: 0, marked: 0 },
    lines: [],
    questions: [],
    share: null,
  };
}

const idle = (secondsUntilAgain: number): Visit => ({ kind: "idle", secondsUntilAgain });

test.for<[string, Visit, number, boolean, string]>([
  [
    "a character that stays",
    { kind: "now", isStaying: true },
    1,
    true,
    "Mia is in the story and keeps talking with the friends. You can change it on the story page.",
  ],
  [
    "another's character that stays",
    { kind: "now", isStaying: true },
    1,
    false,
    "Mia is in the story and keeps talking with the friends.",
  ],
  ["one being welcomed", { kind: "now", isStaying: false }, 1, true, "Mia is in the story now."],
  ["the next in line", { kind: "waiting", ahead: 0 }, 1, true, "Mia is next to go into the story."],
  [
    "one further back",
    { kind: "waiting", ahead: 3 },
    1,
    true,
    "Mia is waiting to go into the story, with 3 ahead.",
  ],
  [
    "one never sent in",
    idle(0),
    0,
    true,
    "Mia hasn't been in the story yet. You send it in from the story page.",
  ],
  ["another's never sent in", idle(0), 0, false, "Mia hasn't been in the story yet."],
  ["another's that left", idle(0), 1, false, ""],
  [
    "one that can go back",
    idle(0),
    1,
    true,
    "You send Mia back in, or change it, on the story page.",
  ],
  [
    "one that can go back in under 90 seconds",
    idle(89),
    1,
    true,
    "Mia was just in the story and can go back in a minute. You can change it on the story page.",
  ],
  [
    "one that must wait 90 seconds",
    idle(90),
    1,
    true,
    "Mia was just in the story and can go back in 2 minutes. You can change it on the story page.",
  ],
])("%s is described", ([, visit, visits, isMine, expected]) => {
  const words = whereabouts(profile(visit, visits), isMine);

  expect(words).toBe(expected);
});
