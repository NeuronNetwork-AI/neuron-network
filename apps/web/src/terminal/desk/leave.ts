import { cleared, hasLines } from "../conversation/conversation.ts";
import { left } from "../conversation/endings.ts";
import { withKept } from "../conversation/redraw.ts";
import { MODEL_KEY } from "../memory/keys.ts";
import type { Recent } from "../memory/recents.ts";
import type { Desk } from "./Desk.ts";
import { closeDrawer } from "./drawer.ts";
import { modelName } from "./hear.ts";
import { hasFinePointer } from "./media.ts";
import { closeReceipt } from "./receiptActions.ts";
import { readRecents, showRecents } from "./shelf.ts";
import { complain, converse, focusBox, hush } from "./speak.ts";
import { follow } from "./stream.ts";

const STILL_SENDING = "Wait a moment: your last message is still being sent.";

export function setPick(desk: Desk, id: string | null): void {
  desk.change({ picked: id });
  if (id) desk.tab.write(MODEL_KEY, id);
}

export function endChat(desk: Desk): void {
  converse(desk, left);
  desk.closeStream();
  showRecents(desk);
}

export function clearScreen(desk: Desk): void {
  closeReceipt(desk);
  converse(desk, cleared);
}

export function newConversation(desk: Desk): void {
  closeDrawer(desk);
  const { conversation } = desk.state();
  if (conversation.sending !== null) return complain(desk, STILL_SENDING);
  if (conversation.chat || hasLines(conversation)) {
    endChat(desk);
    converse(desk, (current) => ({ ...current, isBusy: false }));
    clearScreen(desk);
    hush(desk);
  }
  if (hasFinePointer() && desk.state().isOpen) focusBox(desk);
}

function drawKept(desk: Desk, recent: Recent): void {
  const name = modelName(desk, recent.model ?? desk.state().picked, recent.name || "The model");
  converse(desk, (conversation) => {
    const drawn = withKept(conversation, recent.turns, name);
    return { ...drawn, chat: recent.id, chatModel: recent.model };
  });
}

export function openRecent(desk: Desk, id: string): void {
  closeDrawer(desk);
  const recent = readRecents(desk).find((candidate) => candidate.id === id);
  if (!recent || recent.id === desk.state().conversation.chat) return;
  if (desk.state().conversation.sending !== null) return complain(desk, STILL_SENDING);
  endChat(desk);
  converse(desk, (current) => ({ ...current, isBusy: false }));
  clearScreen(desk);
  if (desk.state().models.some((model) => model.id === recent.model)) setPick(desk, recent.model);
  drawKept(desk, recent);
  showRecents(desk);
  desk.bottom.goToEnd();
  follow(desk);
}
