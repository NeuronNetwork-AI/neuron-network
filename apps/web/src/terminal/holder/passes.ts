import type { Desk } from "../desk/Desk.ts";
import { PASS_KEY } from "../memory/keys.ts";
import { usablePass } from "../../wallet/pass.ts";
import type { Pass } from "../../wallet/pass.ts";
import type { WalletWindow } from "./walletWindow.ts";

export const readPass = (desk: Desk) => usablePass(desk.tab.read(PASS_KEY), Date.now());

export function renderWallet(desk: Desk): void {
  desk.change({ pass: readPass(desk) });
}

export function inWindow(desk: Desk, changes: Partial<WalletWindow>): void {
  desk.change({ walletWindow: { ...desk.state().walletWindow, ...changes } });
}

export function say(desk: Desk, status: string, isStatusError = false): void {
  inWindow(desk, { status, isStatusError });
}

export function settlePass(desk: Desk, pass: Pass | null): void {
  const wait = desk.passWait;
  desk.passWait = null;
  wait?.resolve(pass);
}

export function closeWindow(desk: Desk): void {
  inWindow(desk, { isOpen: false });
  settlePass(desk, readPass(desk));
}
