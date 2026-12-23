import { blocked } from "../moderation/index.ts";
import { LIMITS } from "./limits.ts";
import { ChatError } from "./refusals.ts";

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const CHAT_FORMAT_MARKS = /<\||\|>/;

export function cleanMessage(raw: unknown, textMax: number = LIMITS.textMax): string {
  if (typeof raw !== "string") throw new ChatError("text");
  if (CONTROL_CHARACTERS.test(raw)) throw new ChatError("text", { message: "That message has characters that can't be sent. Type it again." });
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) throw new ChatError("text");
  if (text.length > textMax) throw new ChatError("text", { message: `A message can be up to ${textMax} characters. That one is ${text.length}.` });
  if (CHAT_FORMAT_MARKS.test(text)) throw new ChatError("text", { message: "A message can't contain <| or |>." });
  if (blocked(text)) throw new ChatError("blocked");
  return text;
}
