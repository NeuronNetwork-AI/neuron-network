import type { Desk } from "./Desk.ts";
import { closeDrawer } from "./drawer.ts";
import { isPhone } from "./media.ts";
import { complain } from "./speak.ts";

export function closeModels(desk: Desk, takesFocusBack: boolean): void {
  const { menuFrom } = desk.state();
  if (!menuFrom) return;
  desk.change({ menuFrom: null });
  if (takesFocusBack) desk.pickButtons.get(menuFrom)?.focus();
}

export function openModels(desk: Desk): void {
  const { models, isSigning, conversation } = desk.state();
  if (models.length === 0) return;
  desk.change({ isListingCommands: false, commandAt: 0 });
  closeDrawer(desk);
  if (!conversation.isBusy && !isSigning) {
    desk.change({ menuFrom: isPhone() ? "top" : "composer", menuAt: Date.now() });
    return;
  }
  if (conversation.isBusy) complain(desk, "You can switch model once this reply is written.");
}
