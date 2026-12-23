import type { BarDesk } from "./BarDesk.ts";
import { quietly, told } from "./note.ts";
import type { NotePart } from "./note.ts";

const SIGNING = "Signing is free and moves no funds. Your question and wallet address are public.";

export function say(desk: BarDesk, ...parts: readonly NotePart[]): void {
  desk.change({ askNote: told(...parts) });
}

export function restAskNote(desk: BarDesk): void {
  const { asks, isSending, questionId, me } = desk.state();
  if (!asks || isSending || questionId) return;
  desk.change({ askNote: quietly(...(me ? [SIGNING] : [])) });
}
