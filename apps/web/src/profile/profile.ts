import type { CharacterShare } from "../wallet/shareLinks.ts";

export type Character = {
  readonly name: string;
  readonly about: string;
  readonly trait: string;
  readonly type: string;
  readonly love: string;
};

export type Visit =
  | { readonly kind: "now"; readonly isStaying: boolean }
  | { readonly kind: "waiting"; readonly ahead: number }
  | { readonly kind: "idle"; readonly secondsUntilAgain: number };

export type StoryLine = {
  readonly who: string | null;
  readonly line: string;
  readonly at: string | null;
};

export type Question = {
  readonly to: string;
  readonly text: string;
  readonly answer: string | null;
};

export type Counts = {
  readonly visits: number;
  readonly said: number;
  readonly asked: number;
  readonly marked: number;
};

export type Profile = {
  readonly wallet: string;
  readonly name: string | null;
  readonly since: string | null;
  readonly character: Character | null;
  readonly visit: Visit;
  readonly counts: Counts;
  readonly lines: readonly StoryLine[];
  readonly questions: readonly Question[];
  readonly share: CharacterShare | null;
};
