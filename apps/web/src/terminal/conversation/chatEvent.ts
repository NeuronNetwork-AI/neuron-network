import type { KeptTurn, Reply } from "./reply.ts";

export type Unfinished = {
  readonly turn: number;
  readonly text: string;
  readonly reply: string;
  readonly state: string;
  readonly ahead: number;
  readonly session: string | undefined;
};

export type Hello = {
  readonly type: "hello";
  readonly chat: string | null;
  readonly textMax: number | null;
  readonly turns: readonly KeptTurn[];
  readonly now: Unfinished | null;
};

export type Work = {
  readonly type: "work";
  readonly turn: number | null;
  readonly sent: number;
  readonly writing: boolean;
  readonly lane: boolean;
};

export type Started = {
  readonly type: "start";
  readonly turn: number | null;
  readonly session: string | undefined;
  readonly kept: number | null;
  readonly of: number | null;
};

export type ChatEvent =
  | Hello
  | Work
  | Started
  | { readonly type: "you"; readonly turn: number; readonly text: string }
  | { readonly type: "waiting"; readonly turn: number | null; readonly ahead: number }
  | { readonly type: "starting"; readonly turn: number | null }
  | { readonly type: "text"; readonly turn: number | null; readonly text: string }
  | { readonly type: "end"; readonly turn: number | null; readonly reply: Reply }
  | { readonly type: "error"; readonly turn: number | null; readonly message: string }
  | { readonly type: "closed"; readonly message: string }
  | { readonly type: "gone" };
