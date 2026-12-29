import type { Desk } from "../desk/Desk.ts";
import { inWindow } from "./passes.ts";

const TRIES = 5;
const PAUSE_MS = 250;

export const isUntouched = (desk: Desk) =>
  desk.state().walletWindow.isOpen && !desk.state().isSigning && !desk.isConnecting;

export function listWallets(desk: Desk, tries = 0): void {
  const choices = desk.wallet.choices();
  if (choices.length > 0) {
    inWindow(desk, { list: { kind: "choices", choices, isPicked: false } });
    return;
  }
  if (tries >= TRIES) {
    inWindow(desk, { list: { kind: "no-wallet" } });
    return;
  }
  inWindow(desk, { list: { kind: "looking" } });
  desk.timers.later(PAUSE_MS, () => {
    if (isUntouched(desk)) listWallets(desk, tries + 1);
  });
}
