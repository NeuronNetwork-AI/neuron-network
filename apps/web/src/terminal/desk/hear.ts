import { applyEvent, lineOf } from "../conversation/applyEvent.ts";
import type { ChatEvent, Hello } from "../conversation/chatEvent.ts";
import { nameOf } from "../models/choice.ts";
import { stopBringing } from "./bringing.ts";
import type { Desk } from "./Desk.ts";
import { keepTurns } from "./shelf.ts";
import { titleOf } from "./title.ts";

export function modelName(desk: Desk, id: string | null, fallback = "The model"): string {
  return nameOf(desk.state().models, id, fallback);
}

function keptFromHello(desk: Desk, { chat, turns, now }: Hello): void {
  if (chat) keepTurns(desk, chat, turns, (turns[0] ?? now)?.text ?? "");
}

function settle(desk: Desk, event: ChatEvent): void {
  if (event.type === "hello") {
    if (event.textMax) desk.change({ textMax: event.textMax });
    keptFromHello(desk, event);
    desk.bottom.goToEnd();
    return;
  }
  if (event.type === "closed" || event.type === "gone") desk.closeStream();
  if (event.type === "gone") stopBringing(desk);
}

function keptFromEnd(desk: Desk, event: ChatEvent): void {
  const { conversation } = desk.state();
  if (event.type !== "end" || event.turn === null || !conversation.chat) return;
  const line = lineOf(conversation, event.turn);
  if (!line) return;
  const kept = { ...event.reply, turn: event.turn, text: line.text };
  keepTurns(desk, conversation.chat, [kept], "");
}

function holdTitle(desk: Desk, title: string): void {
  const pane = desk.state().conversation.panes.at(-1)?.key;
  if (pane !== undefined) desk.change({ heldTitle: { title, pane } });
}

export function hear(desk: Desk, event: ChatEvent): void {
  const { conversation, picked } = desk.state();
  const name = modelName(desk, conversation.chatModel ?? picked);
  const title = titleOf(desk.state());
  desk.change({ conversation: applyEvent(conversation, event, name) });
  if (event.type === "closed") holdTitle(desk, title);
  keptFromEnd(desk, event);
  settle(desk, event);
}
