import type { Reply } from "./reply.ts";

export type Turn = {
  readonly text: string;
  readonly name: string;
  readonly number: number | null;
  readonly session: string | undefined;
  readonly isStarted: boolean;
  readonly words: string | null;
  readonly work: string | null;
  readonly trimmed: string | null;
  readonly finished: Reply | null;
};

export function newTurn(text: string, name: string): Turn {
  return {
    text,
    name,
    number: null,
    session: undefined,
    isStarted: false,
    words: "",
    work: null,
    trimmed: null,
    finished: null,
  };
}

export const working = (turn: Turn, work: string): Turn => ({ ...turn, work });

export const failed = (turn: Turn): Turn => ({ ...turn, work: null, words: null });

export function finished(turn: Turn, reply: Reply): Turn {
  return {
    ...turn,
    finished: reply,
    words: turn.words === null ? null : reply.reply.trim() || "(no reply)",
    work: null,
    session: reply.session || turn.session,
  };
}

export function grown(turn: Turn, more: string): Turn {
  const text = turn.isStarted ? more : more.replace(/^\s+/, "");
  const words = turn.words === null ? null : turn.words + text;
  return { ...turn, words, isStarted: turn.isStarted || text !== "" };
}
