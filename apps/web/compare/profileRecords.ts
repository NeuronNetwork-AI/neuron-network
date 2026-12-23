import type { BrowserWallet } from "./fakeBrowserWallets.ts";
import type { Answer } from "./scenario.ts";

export const ADDRESS = "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz";
export const OTHER = "9aBcBBBBBBBBBBBBBBBBBBBBBBBBBBBB7xYz";

const line = (who: string | null, text: string, day: number) => ({
  who,
  line: text,
  at: `2026-12-0${day}T12:34:00Z`,
});

export const FULL = {
  visits: 3,
  said: 1,
  lines: [
    line("Mia", "An older visit that is not shown.", 1),
    line(null, "A little cat came down the path.", 2),
    line("Mia", "I love the moon.", 2),
    line("Lily", "Come and sit with us.", 3),
    line("Ben", "Look up there.", 3),
    line("Max", "It is very round.", 4),
  ],
  questions: {
    asked: 2,
    answered: 1,
    recent: [
      { to: "lily", text: "What do you like?", line: "I like the pond." },
      { to: "narrator", text: "Make it rain" },
    ],
  },
  picks: { sheets: 1, marked: 10 },
  share: { path: `/feed/share/${ADDRESS}/7`, text: "Meet Mia." },
};

export function profileAnswer(changes: object = {}): Answer {
  const body = {
    wallet: ADDRESS,
    name: "Sam",
    since: "2026-12-01T12:00:00Z",
    character: { name: "Mia", about: "a shy cat", trait: "shy", type: "cat", love: "the moon" },
    visit: { state: "idle", again: 0 },
    visits: 1,
    said: 0,
    lines: [],
    questions: { asked: 0, answered: 0, recent: [] },
    picks: { sheets: 0, marked: 0 },
    ...changes,
  };
  return { status: 200, body };
}

export function wallet(changes: Partial<BrowserWallet> = {}): BrowserWallet {
  return { name: "Testwallet", address: ADDRESS, connects: true, signing: "signs", ...changes };
}
