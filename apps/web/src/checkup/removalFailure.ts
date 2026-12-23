import { isRecord } from "../server/records.ts";

const LONGEST_SHOWN = 200;
const TURNED_DOWN = /reject|denied|cancel|declined|User/i;
const EXPIRED = /blockhash|expired|too old/i;

function messageOf(error: unknown): string {
  return String((isRecord(error) && error["message"]) || error);
}

export function removalFailure(error: unknown): string {
  const message = messageOf(error);
  if (TURNED_DOWN.test(message)) return "You didn't approve it, so nothing was sent.";
  if (EXPIRED.test(message)) {
    return "The transaction waited too long and expired before it was sent. Nothing was removed. Try again.";
  }
  const shown = message.length > LONGEST_SHOWN ? `${message.slice(0, LONGEST_SHOWN)}…` : message;
  return `It didn't go through, and nothing was removed. The wallet said: ${shown}`;
}
