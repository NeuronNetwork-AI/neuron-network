import { showModels } from "../models/showModels.ts";
import { askTerminal } from "../send/chatServer.ts";
import { stopBringing } from "./bringing.ts";
import type { Desk } from "./Desk.ts";
import { hasFinePointer } from "./media.ts";
import { focusBox } from "./speak.ts";
import type { Hint, TerminalState } from "./state.ts";

function hintAfter({ hint }: TerminalState, wasOpen: boolean): Hint {
  if (wasOpen && hint.kind === "said" && hint.isKept) return hint;
  return { kind: "empty" };
}

export function setOpen(desk: Desk, isOpen: boolean, state?: "closed" | "down"): void {
  const wasOpen = desk.state().isOpen;
  if (!isOpen) stopBringing(desk);
  const link = isOpen ? "live" : (state ?? "closed");
  const hint: Hint = isOpen ? hintAfter(desk.state(), wasOpen) : { kind: state ?? "closed" };
  desk.change({ isOpen, link, hint });
  if (isOpen && !wasOpen && hasFinePointer() && !desk.state().walletWindow.isOpen) focusBox(desk);
}

export async function check(desk: Desk): Promise<void> {
  const answer = await askTerminal(desk.server);
  if (answer.kind === "open") {
    setOpen(desk, true);
    if (answer.textMax) desk.change({ textMax: answer.textMax });
    showModels(desk, answer.models);
  } else if (answer.kind === "closed") setOpen(desk, false, "closed");
  else if (answer.kind === "unsure") setOpen(desk, desk.state().isOpen);
  else setOpen(desk, false, "down");
}

export function tryAgain(desk: Desk): void {
  desk.change({ hint: { kind: "retrying" } });
  void check(desk);
}
