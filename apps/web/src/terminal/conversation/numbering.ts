import { added, changeTurn, turnOf } from "./conversation.ts";
import type { Conversation } from "./conversation.ts";
import { newTurn, working } from "./turn.ts";

export function numbered(conversation: Conversation, turn: number, key: number): Conversation {
  const next = changeTurn(conversation, key, (line) => ({ ...line, number: turn }));
  return { ...next, numbered: new Map(conversation.numbered).set(turn, key) };
}

export function lastSession(conversation: Conversation): string | undefined {
  return [...conversation.numbered.values()]
    .map((key) => turnOf(conversation, key)?.session)
    .findLast(Boolean);
}

type Numbered = {
  readonly turn: number;
  readonly text: string;
  readonly name: string;
};

function isWaitingFor(conversation: Conversation, text: string): boolean {
  const sent = turnOf(conversation, conversation.sending ?? undefined);
  return sent !== null && sent.number === null && sent.text === text;
}

export function adopted(conversation: Conversation, { turn, text, name }: Numbered): Conversation {
  if (conversation.numbered.has(turn)) return conversation;
  const { sending } = conversation;
  if (sending !== null && isWaitingFor(conversation, text)) {
    return numbered(conversation, turn, sending);
  }
  const key = conversation.nextKey;
  const line = working(newTurn(text, name), "Waiting for the chain");
  return numbered(added(conversation, { kind: "turn", turn: line }), turn, key);
}
