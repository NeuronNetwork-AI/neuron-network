import { currentPane } from "../conversation/conversation.ts";
import type { Conversation } from "../conversation/conversation.ts";

export type AnswerPhase = "resting" | "thinking" | "writing";

export function answerPhase(conversation: Conversation): AnswerPhase {
  if (!conversation.isBusy) return "resting";
  const latest = currentPane(conversation).findLast((entry) => entry.kind === "turn");
  return latest?.turn.isStarted ? "writing" : "thinking";
}
