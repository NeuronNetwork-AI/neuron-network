import type { Bytes } from "./bytes.ts";
import { textBytes, toBase64 } from "./bytes.ts";

export type Turn = { readonly from: "system" | "user" | "model"; readonly text: string };
export type Conversation = { readonly kind: "text"; readonly turns: readonly Turn[] } | { readonly kind: "tokens"; readonly tokens: readonly number[] };
export type Sampling = { readonly temp: number; readonly minP: number; readonly repeat: number; readonly repeatWindow: number };

export type PrivateQuestion = {
  readonly model: string;
  readonly conversation: Conversation;
  readonly seed: bigint;
  readonly sampling: Sampling;
  readonly longestAnswer: number;
  readonly salt: Bytes;
  readonly requestId: Bytes;
};

export const turnsOf = ({ conversation }: PrivateQuestion): readonly Turn[] => (conversation.kind === "text" ? conversation.turns : []);

function wellFormed(conversation: Conversation): Conversation {
  if (conversation.kind === "tokens") return conversation;
  return { ...conversation, turns: conversation.turns.map(({ from, text }) => ({ from, text: text.toWellFormed() })) };
}

export function writeQuestion(question: PrivateQuestion): Bytes {
  const { seed, salt, requestId, ...rest } = question;
  return textBytes(JSON.stringify({ ...rest, conversation: wellFormed(rest.conversation), seed: String(seed), salt: toBase64(salt), requestId: toBase64(requestId) }));
}
