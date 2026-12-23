import { isHome } from "../../conversation/conversation.ts";
import type { TerminalState } from "../../desk/state.ts";

export function placeholderOf({ isOpen, link, conversation, models }: TerminalState): string {
  const isChecked = link !== "connecting";
  if (!isOpen && isChecked) return "Not open right now";
  if (conversation.isBusy) return "The model is answering…";
  if (isOpen && isChecked && models.length === 0) return "No model is running right now";
  return isHome(conversation)
    ? "Ask anything, or type / for a command"
    : "Reply, or type / for a command";
}
