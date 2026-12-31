import type { ChatEvent, Started } from "./chatEvent.ts";
import { added, changeTurn, turnOf } from "./conversation.ts";
import type { Conversation } from "./conversation.ts";
import { closed, gone } from "./endings.ts";
import { adopted } from "./numbering.ts";
import { redrawn } from "./redraw.ts";
import { failed, finished, grown, working } from "./turn.ts";
import type { Turn } from "./turn.ts";
import { READING_ON_CHAIN, trimmedText, waitingText, workText } from "./workText.ts";

function onTurn(
  conversation: Conversation,
  number: number | null,
  change: (turn: Turn) => Turn,
): Conversation {
  const key = number === null ? undefined : conversation.numbered.get(number);
  return changeTurn(conversation, key, change);
}

function started(turn: Turn, { session, kept, of }: Started): Turn {
  const isTrimmed = of !== null && of > 0 && (kept ?? 0) < of;
  const trimmed = isTrimmed ? trimmedText(kept ?? 0) : turn.trimmed;
  return working({ ...turn, session, trimmed }, READING_ON_CHAIN);
}

function erred(conversation: Conversation, number: number | null, text: string): Conversation {
  const next = added(onTurn(conversation, number, failed), { kind: "error", text });
  return { ...next, isBusy: false };
}

type LineEvent = Extract<
  ChatEvent,
  { readonly type: "waiting" | "starting" | "start" | "work" | "text" }
>;

function changed(turn: Turn, event: LineEvent): Turn {
  switch (event.type) {
    case "waiting":
      return working(turn, waitingText(event.ahead));
    case "starting":
      return working(turn, "Starting");
    case "start":
      return started(turn, event);
    case "work":
      return working(turn, workText(event, turn.isStarted));
    case "text":
      return grown(turn, event.text);
  }
}

export function applyEvent(
  conversation: Conversation,
  event: ChatEvent,
  name: string,
): Conversation {
  switch (event.type) {
    case "hello":
      return redrawn(conversation, event, name);
    case "you":
      return adopted(conversation, { turn: event.turn, text: event.text, name });
    case "end": {
      const next = onTurn(conversation, event.turn, (turn) => finished(turn, event.reply));
      return { ...next, isBusy: false };
    }
    case "error":
      return erred(conversation, event.turn, event.message);
    case "closed":
      return closed(conversation, event.message);
    case "gone":
      return gone(conversation);
    case "waiting":
    case "starting":
    case "start":
    case "work":
    case "text":
      return onTurn(conversation, event.turn, (turn) => changed(turn, event));
  }
}

export function lineOf(conversation: Conversation, number: number | null): Turn | null {
  return number === null ? null : turnOf(conversation, conversation.numbered.get(number));
}
