import type { CastSeed, ReaderSeed } from "../feed/events.ts";
import type { LogEntry } from "./logEntries.ts";

export type FeedMode = "live" | "replay" | null;

export type FeedStatus = {
  readonly mode: FeedMode;
  readonly label: string;
};

export type CastMember = CastSeed & { readonly isSpeaking: boolean };

export type Reader = ReaderSeed & { readonly isSpeaking: boolean };

export type Totals = {
  readonly lines: number;
  readonly tokens: number;
  readonly slots: ReadonlySet<number>;
};

export type StoryState = {
  readonly status: FeedStatus;
  readonly cast: readonly CastMember[] | null;
  readonly readers: readonly Reader[];
  readonly introNames: string;
  readonly modelLine: string;
  readonly statsLine: string;
  readonly takesPicks: boolean;
  readonly totals: Totals;
  readonly log: readonly LogEntry[] | null;
  readonly turns: ReadonlyMap<number, number>;
  readonly nextKey: number;
};

export const NO_TOTALS: Totals = { lines: 0, tokens: 0, slots: new Set() };

export const INITIAL_STORY: StoryState = {
  status: { mode: null, label: "Connecting" },
  cast: null,
  readers: [],
  introNames: "Lily, Ben, Max and a narrator",
  modelLine: "",
  statsLine: "",
  takesPicks: false,
  totals: NO_TOTALS,
  log: null,
  turns: new Map(),
  nextKey: 0,
};

export function emptiedStory(state: StoryState): StoryState {
  return { ...state, log: [], turns: new Map(), totals: NO_TOTALS };
}
