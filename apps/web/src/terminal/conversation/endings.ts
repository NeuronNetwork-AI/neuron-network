import { added, changeCurrentPane, withNewPane } from "./conversation.ts";
import type { Conversation } from "./conversation.ts";

export const NEW_RULE = "New conversation";
const GONE =
  "That conversation has ended: it went unused for a long time, or the terminal restarted. Your next message starts a new one.";

export function left(conversation: Conversation): Conversation {
  return { ...conversation, chat: null, chatModel: null };
}

export const withNote = (conversation: Conversation, text: string) =>
  added(conversation, { kind: "note", note: { kind: "text", text } });

export function endedWith(conversation: Conversation, note: string, rule = NEW_RULE) {
  const noted = withNote(conversation, note);
  return withNewPane(added(noted, { kind: "rule", text: rule }));
}

export function withoutBringing(conversation: Conversation): Conversation {
  return changeCurrentPane(conversation, (entries) =>
    entries.filter(
      (entry) =>
        entry.kind !== "note" ||
        (entry.note.kind !== "bringing" && entry.note.kind !== "not-brought"),
    ),
  );
}

export function closed(conversation: Conversation, message: string): Conversation {
  return { ...endedWith(left(conversation), message), isBusy: false };
}

export function gone(conversation: Conversation): Conversation {
  const ended = { ...left(conversation), isBusy: false };
  if (conversation.numbered.size === 0) return withoutBringing(ended);
  return endedWith(ended, GONE);
}
