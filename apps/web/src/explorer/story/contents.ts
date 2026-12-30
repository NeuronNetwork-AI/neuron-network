import { chatMessages, chatRows, CHAT_ROLES } from "./chat.ts";
import type { ChatRow } from "./chat.ts";
import type { StoryText } from "./storyText.ts";

export type Contents = { readonly description: string; readonly note: string } & (
  | { readonly kind: "chat"; readonly rows: readonly ChatRow[] }
  | { readonly kind: "text"; readonly prompt: string; readonly text: string }
);

const FROM_ACCOUNT =
  "Read from this account's word pieces and the model's vocabulary, exactly as the program stored them.";
const FROM_CONVERSATION =
  "Read with getConversation, which turns the conversation's word pieces into text with the model's vocabulary.";

export function sessionContents(
  { prompt, text }: StoryText,
  isCharacter: boolean,
): Contents | null {
  if (!prompt && !text) return null;
  const chat = chatMessages(prompt + text);
  if (chat) {
    const rows = chat.map(([role, content]) => ({
      who: CHAT_ROLES.get(role) ?? role,
      text: content.trim(),
    }));
    const description =
      "The whole story so far, as the model reads it: the setup, then each question our server asked and the model's answer. Only the part of an answer that made it into a line is kept.";
    return { kind: "chat", rows, description, note: FROM_ACCOUNT };
  }
  const shown = prompt
    ? "The prompt is in grey, and what the model wrote is in white."
    : "What the model wrote.";
  const cut = isCharacter
    ? " The terminal shows the line up to its closing quote. The model can write a few words past it before the Steps stop."
    : "";
  return { kind: "text", prompt, text, description: `${shown}${cut}`, note: FROM_ACCOUNT };
}

export function conversationContents(all: string, isStory: boolean): Contents {
  const rows = chatRows(all);
  const note = FROM_CONVERSATION;
  if (!rows) {
    const description = "Everything in the conversation, as the model reads it.";
    return { kind: "text", prompt: "", text: all, description, note };
  }
  const description = isStory
    ? "The story as the model reads it now: the setup, then each question our server asked and the answer the chain wrote. Only the part of an answer that made it into a line is kept."
    : "Everything in the conversation, as the model reads it: the setup, each message and each answer.";
  return { kind: "chat", rows, description, note };
}
