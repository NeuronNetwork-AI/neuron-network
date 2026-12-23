import type { Turn } from "./turn.ts";

export type Note =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "help" }
  | { readonly kind: "session"; readonly session: string }
  | { readonly kind: "unknown-command"; readonly command: string }
  | { readonly kind: "bringing" }
  | { readonly kind: "not-brought" };

export type Content =
  | { readonly kind: "note"; readonly note: Note }
  | { readonly kind: "error"; readonly text: string }
  | { readonly kind: "rule"; readonly text: string }
  | { readonly kind: "turn"; readonly turn: Turn };

export type Entry = Content & {
  readonly key: number;
  readonly isNew: boolean;
};

export type Pane = {
  readonly key: number;
  readonly entries: readonly Entry[];
};
