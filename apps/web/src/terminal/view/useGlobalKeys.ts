import { useEffect } from "react";
import { closeCommands } from "../composer/actions.ts";
import type { Desk } from "../desk/Desk.ts";
import { closeDrawer } from "../desk/drawer.ts";
import { isPhone } from "../desk/media.ts";
import { closeModels } from "../desk/menu.ts";
import { closeReceipt } from "../desk/receiptActions.ts";

const INSIDE_MODELS = "[data-models-menu], [data-pick], [data-open-models]";

function clicked(desk: Desk, { target }: MouseEvent): void {
  if (!(target instanceof Element)) return;
  if (!target.closest(INSIDE_MODELS)) closeModels(desk, false);
  if (!target.closest("[data-box]")) closeCommands(desk);
}

function escaped(desk: Desk, event: KeyboardEvent): void {
  if (event.key !== "Escape" || desk.state().walletWindow.isOpen) return;
  if (desk.state().receipt && !event.defaultPrevented) return closeReceipt(desk, true);
  closeDrawer(desk, true);
}

export function useGlobalKeys(desk: Desk): void {
  useEffect(() => {
    const click = (event: MouseEvent) => clicked(desk, event);
    const press = (event: KeyboardEvent) => escaped(desk, event);
    const resize = () => {
      if (!isPhone()) closeDrawer(desk);
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", press);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", press);
      window.removeEventListener("resize", resize);
    };
  }, [desk]);
}
