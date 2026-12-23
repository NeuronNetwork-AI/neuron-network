import type { CastMember } from "./feedEvent.ts";

export type StoryLine = {
  readonly key: number;
  readonly tone: string;
  readonly name: string;
  readonly text: string;
  readonly isNew: boolean;
  readonly isWriting: boolean;
};

export type Writing = { readonly key: number; readonly raw: string; readonly kind: string };

export type Pill = "recent" | "live" | "reconnecting";

export type StoryState = {
  readonly lines: readonly StoryLine[] | null;
  readonly pill: Pill;
  readonly note: string | null;
  readonly latestLine: number | null;
  readonly run: { readonly id: unknown } | null;
  readonly isStarted: boolean;
  readonly cast: ReadonlyMap<string, CastMember>;
  readonly writing: ReadonlyMap<number, Writing>;
  readonly nextKey: number;
};

export const UNHEARD: StoryState = {
  lines: null,
  pill: "recent",
  note: null,
  latestLine: null,
  run: null,
  isStarted: false,
  cast: new Map(),
  writing: new Map(),
  nextKey: 0,
};
