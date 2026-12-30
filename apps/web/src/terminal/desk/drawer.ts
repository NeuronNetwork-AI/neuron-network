import { MENU_HIDDEN_KEY } from "../memory/keys.ts";
import type { Desk } from "./Desk.ts";
import { isPhone } from "./media.ts";

export function closeDrawer(desk: Desk, takesFocusBack = false): void {
  if (!desk.state().isDrawerOpen) return;
  desk.change({ isDrawerOpen: false });
  if (takesFocusBack) desk.menuButton?.focus();
}

export function hideMenu(desk: Desk, isMenuHidden: boolean): void {
  desk.change({ isMenuHidden });
  desk.device.write(MENU_HIDDEN_KEY, isMenuHidden ? "1" : "0");
}

export function toggleMenu(desk: Desk): void {
  const { isDrawerOpen, isMenuHidden } = desk.state();
  if (isPhone()) desk.change({ isDrawerOpen: !isDrawerOpen });
  else hideMenu(desk, !isMenuHidden);
}
