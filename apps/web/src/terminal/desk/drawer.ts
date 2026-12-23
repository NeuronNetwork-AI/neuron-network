import { flushSync } from "react-dom";
import { RAIL_KEY } from "../memory/keys.ts";
import type { Desk } from "./Desk.ts";

export function openDrawer(desk: Desk): void {
  desk.change({ isDrawerOpen: true });
}

export function closeDrawer(desk: Desk, takesFocusBack = false): void {
  if (!desk.state().isDrawerOpen) return;
  if (!takesFocusBack) return desk.change({ isDrawerOpen: false });
  flushSync(() => desk.change({ isDrawerOpen: false }));
  desk.menuButton?.focus();
}

export function setRail(desk: Desk, isRail: boolean): void {
  desk.change({ isRail });
  desk.device.write(RAIL_KEY, isRail ? "1" : "0");
}
