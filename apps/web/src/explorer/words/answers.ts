import type { Answer } from "../rpc/parseAnswer.ts";
import { quote, said } from "./parts.ts";
import type { Part } from "./parts.ts";

export const ENDED: ReadonlyMap<string, string> = new Map([
  ["turn", "The model ended it."],
  ["limit", "It reached its length limit."],
  ["full", "The conversation ran out of room."],
]);

export function answerText(answer: Answer): string {
  return (answer.text ?? "").replace(/<\|im_end\|>[\s\S]*$/, "");
}

export function stop(text: string): string {
  return /[.?!…]["”']?\s*$/.test(text) ? "" : ".";
}

export function sayAnswer(text: string, max = 300): Part[] {
  if (!/^\s*["“]/.test(text)) return quote(text, max);
  return [said(text.length > max ? `${text.slice(0, max)}…` : text.trim())];
}

export function answerIn(
  answers: readonly Answer[],
  conversation: string,
  asked: number,
): Answer | undefined {
  return answers.find((a) => a.conversation === conversation && a.requestSlot === asked);
}
