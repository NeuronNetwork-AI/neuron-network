import type { Answer } from "../scenario.ts";

export const ok = (body: unknown): Answer => ({ status: 200, body });
export const failing = (status: number): Answer => ({ status, body: {} });

const SMALL = "8fZ3mJ4tJ9Q2mM6Lr3B1oNqgk7kU3vW5aD2sXyHcE1pT";
const LARGE = "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM";
const MACHINE = "7xKpBBBBBBBBBBBBBBBBBBBBBBBBBBBB9mNv";

export const MODELS = ok({
  window: 300,
  models: [
    { address: SMALL, name: "SmolLM2", bytes: 365_666_711 },
    { address: LARGE, name: "Qwen3 4B", bytes: 4_035_751_933 },
  ],
});

const writer = { key: MACHINE, written: 1200, late: 3, wrong: 0, out: false };
const checker = {
  key: "CheckerKeyAAAAAAAAAAAAAAAAAAAAAAzzzz",
  first: "2026-12-01T12:00:00Z",
  last: "2026-12-20T11:55:00Z",
  active: true,
  slot: 5000,
  checked: 1200,
  agrees: true,
  disagrees: null,
  solana: 4000,
  answers: { mode: "all", from: 10, seen: 40, run: 40, taken: 7, recorded: [LARGE] },
};

export const LIST = {
  at: "2026-12-20T12:00:00Z",
  count: 1500,
  active: 1,
  reports: 40,
  writers: [
    { ...writer, cards: 8, cardBytes: 96 * 2 ** 30 },
    { ...writer, key: "OutOutOutOutOutOutOutOutOutOutOut1111", out: true, wrong: 3 },
    { ...writer, key: "BackBackBackBackBackBackBackBack2222", reconnecting: true },
  ],
  list: [
    checker,
    {
      ...checker,
      key: "OddOddOddOddOddOddOddOddOddOddOd3333",
      disagrees: 812,
      verdict: { slot: 812, kind: "odd", agree: 2 },
      odd: { at: [812, 4000], after: 3 },
      answers: { checked: false, from: null },
    },
    {
      ...checker,
      key: "QuietQuietQuietQuietQuietQuiet44444",
      active: false,
      agrees: null,
      solana: null,
      answers: null,
    },
  ],
  pending: [{ key: "PendPendPendPendPendPendPendPend5555", job: "writes", since: null }],
};

export const MANY = {
  ...LIST,
  count: 0,
  list: [],
  pending: [],
  writers: Array.from({ length: 27 }, (_, index) => ({
    ...writer,
    key: `${String(index + 1).padStart(4, "0")}MachineMachineMachineMachine`,
  })),
};

export const EMPTY = { ...LIST, count: 0, reports: 0, writers: [], list: [], pending: [] };

export const MINE = ok({
  machines: [
    { key: MACHINE, status: "trial", written: 12, wrong: 1 },
    { key: "OutOutOutOutOutOutOutOutOutOutOut1111", status: "out", written: 4, wrong: 3 },
  ],
});

export const CHAT = ok({
  models: [{ id: "big", holders: true, minUsd: 50, minFrom: "2027-01-05T14:00:00Z" }],
});

export const BASE = {
  "/feed/operators/list": ok(LIST),
  "/feed/models": MODELS,
  "/feed/chat": CHAT,
};
