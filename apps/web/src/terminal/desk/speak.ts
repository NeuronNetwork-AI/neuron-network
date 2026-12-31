import { added, hasLines } from "../conversation/conversation.ts";
import type { Conversation } from "../conversation/conversation.ts";
import type { Note } from "../conversation/entry.ts";
import type { Desk } from "./Desk.ts";

export function converse(desk: Desk, change: (conversation: Conversation) => Conversation): void {
  desk.change({ conversation: change(desk.state().conversation) });
}

export function note(desk: Desk, content: Note): void {
  converse(desk, (conversation) => added(conversation, { kind: "note", note: content }));
}

export const noteText = (desk: Desk, text: string) => note(desk, { kind: "text", text });

export function hush(desk: Desk): void {
  desk.change({ hint: { kind: "empty" } });
}

export function complain(desk: Desk, text: string): void {
  desk.change({ hint: { kind: "said", text, isError: true, isKept: true } });
}

export function remark(desk: Desk, text: string): void {
  desk.change({ hint: { kind: "said", text, isError: false, isKept: true } });
}

export function announce(desk: Desk, text: string): void {
  if (hasLines(desk.state().conversation)) noteText(desk, text);
  else remark(desk, text);
}

export function focusBox(desk: Desk): void {
  desk.change({ boxFocus: desk.state().boxFocus + 1 });
}
