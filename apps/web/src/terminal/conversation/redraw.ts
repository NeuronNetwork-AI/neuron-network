import type { Hello, Unfinished } from "./chatEvent.ts";
import { added, changeCurrentPane } from "./conversation.ts";
import type { Conversation } from "./conversation.ts";
import { numbered } from "./numbering.ts";
import type { KeptTurn } from "./reply.ts";
import { finished, newTurn } from "./turn.ts";
import type { Turn } from "./turn.ts";
import { unfinishedText } from "./workText.ts";

export function withTurn(
  conversation: Conversation,
  turn: Turn,
  number: number,
  isNew: boolean,
): Conversation {
  const key = conversation.nextKey;
  return numbered(added(conversation, { kind: "turn", turn }, isNew), number, key);
}

export function withKept(
  conversation: Conversation,
  turns: readonly KeptTurn[],
  name: string,
): Conversation {
  return turns.reduce(
    (drawn, kept) => withTurn(drawn, finished(newTurn(kept.text, name), kept), kept.turn, false),
    conversation,
  );
}

function unfinishedTurn(now: Unfinished, name: string): Turn {
  return {
    ...newTurn(now.text, name),
    session: now.session,
    words: now.reply.replace(/^\s+/, ""),
    isStarted: now.reply !== "",
    work: unfinishedText(now),
  };
}

export function redrawn(conversation: Conversation, hello: Hello, name: string): Conversation {
  const emptied = changeCurrentPane(conversation, () => []);
  const kept = withKept({ ...emptied, numbered: new Map(), isBusy: false }, hello.turns, name);
  const { now } = hello;
  if (!now) return kept;
  return { ...withTurn(kept, unfinishedTurn(now, name), now.turn, true), isBusy: true };
}
