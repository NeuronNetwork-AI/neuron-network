import { plural } from "../words.ts";
import type { Unfinished, Work } from "./chatEvent.ts";

const READING = "Reading your message on chain";

export const READING_ON_CHAIN = READING;

export function waitingText(ahead: number): string {
  if (!ahead) return "Waiting for the chain · yours is next";
  return `Waiting for the chain · ${plural(ahead, "message")} ahead of yours`;
}

export function unfinishedText({ state, ahead }: Unfinished): string {
  if (state === "waiting") return waitingText(ahead);
  if (state === "writing") return "Writing";
  return state === "reading" ? READING : "Starting";
}

function laneText({ writing }: Work): string {
  return writing ? "Writing" : "Reading your message";
}

export function workText(work: Work, isStarted: boolean): string {
  const transactions = plural(work.sent, "transaction");
  if (isStarted) return work.lane ? "Writing" : `Writing · ${transactions}`;
  if (work.lane) return laneText(work);
  return `${work.writing ? "Writing" : READING} · ${transactions}`;
}

export function trimmedText(kept: number): string {
  const start = "The conversation got too long for the model's memory, so";
  if (!kept) return `${start} it starts again from this message.`;
  return `${start} it now remembers your last ${plural(kept, "message")}.`;
}
