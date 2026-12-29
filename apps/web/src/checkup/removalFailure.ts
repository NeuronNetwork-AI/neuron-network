import { isRecord } from "../server/records.ts";

const LONGEST_SHOWN = 200;
const TURNED_DOWN = /reject|denied|cancel|declined|User/i;
const EXPIRED = /blockhash|expired|too old/i;

type Reason = "turned-down" | "expired" | "other";

function messageOf(error: unknown): string {
  return String((isRecord(error) && error["message"]) || error);
}

function reasonIn(message: string): Reason {
  if (TURNED_DOWN.test(message)) return "turned-down";
  return EXPIRED.test(message) ? "expired" : "other";
}

function walletSaid(message: string): string {
  const shown = message.length > LONGEST_SHOWN ? `${message.slice(0, LONGEST_SHOWN)}…` : message;
  return `The wallet said: ${shown}`;
}

export function removalFailure(error: unknown): string {
  const message = messageOf(error);
  switch (reasonIn(message)) {
    case "turned-down":
      return "You didn't approve it, so nothing was sent.";
    case "expired":
      return "The transaction waited too long and expired before it was sent. Nothing was removed. Try again.";
    case "other":
      return `It didn't go through, and nothing was removed. ${walletSaid(message)}`;
  }
}

const capitalized = (words: string) => `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;

export function stoppedAt(which: string, error: unknown): string {
  const message = messageOf(error);
  switch (reasonIn(message)) {
    case "turned-down":
      return `You didn't approve ${which}, so it wasn't sent.`;
    case "expired":
      return `${capitalized(which)} expired before it was sent.`;
    case "other":
      return `${capitalized(which)} didn't go through. ${walletSaid(message)}`;
  }
}
