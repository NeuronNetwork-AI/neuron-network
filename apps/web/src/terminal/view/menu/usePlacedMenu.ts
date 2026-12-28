import { useLayoutEffect, useRef } from "react";
import type { Desk } from "../../desk/Desk.ts";
import { isPhone } from "../../desk/media.ts";
import type { PickButton } from "../../desk/state.ts";
import { placeUnder } from "./placement.ts";
import type { Box } from "./placement.ts";

function edges(anchor: HTMLElement): Box {
  const { left, right, top, bottom } = anchor.getBoundingClientRect();
  const box = anchor.closest("[data-box]")?.getBoundingClientRect();
  return { left: box?.left ?? left, right, top: box?.top ?? top, bottom: box?.bottom ?? bottom };
}

function place(menu: HTMLElement, anchor: HTMLElement): void {
  const spot = placeUnder(edges(anchor), {
    width: window.innerWidth,
    height: window.innerHeight,
    menuWidth: menu.offsetWidth,
    menuHeight: menu.offsetHeight,
    isPhone: isPhone(),
  });
  Object.assign(menu.style, spot);
}

function focusChosen(menu: HTMLElement): void {
  const chosen = menu.querySelector<HTMLElement>('[aria-checked="true"]');
  (chosen ?? menu.querySelector<HTMLElement>(".menu__model"))?.focus();
}

export function usePlacedMenu(desk: Desk, from: PickButton | null) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    const anchor = from && desk.pickButtons.get(from);
    if (!element || !anchor) return undefined;
    const placeAgain = () => place(element, anchor);
    placeAgain();
    focusChosen(element);
    window.addEventListener("resize", placeAgain);
    return () => window.removeEventListener("resize", placeAgain);
  }, [desk, from]);
  return menu;
}
