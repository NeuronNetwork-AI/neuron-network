import { turnOf } from "../conversation/conversation.ts";
import type { Desk } from "./Desk.ts";

export function closeReceipt(desk: Desk, takesFocusBack = false): void {
  const { receipt } = desk.state();
  if (!receipt) return;
  desk.change({ receipt: null });
  if (takesFocusBack) desk.chainButtons.get(receipt.key)?.focus();
}

export function toggleReceipt(desk: Desk, key: number): void {
  const { receipt, conversation } = desk.state();
  if (receipt?.key === key) return closeReceipt(desk, true);
  const turn = turnOf(conversation, key);
  if (!turn?.finished) return;
  const opening = (receipt?.opening ?? 0) + 1;
  desk.change({ receipt: { key, name: turn.name, reply: turn.finished, opening } });
}
