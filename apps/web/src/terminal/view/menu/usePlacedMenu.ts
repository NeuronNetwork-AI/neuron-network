import { useLayoutEffect, useRef } from "react";
import type { Desk } from "../../desk/Desk.ts";
import { isPhone } from "../../desk/media.ts";
import type { PickButton } from "../../desk/state.ts";
import { placeUnder } from "./placement.ts";

function place(menu: HTMLElement, button: HTMLElement, chatBox: HTMLElement | null): void {
  const anchor = (chatBox ?? button).getBoundingClientRect();
  menu.style.width = chatBox ? `${anchor.width}px` : "";
  const spot = placeUnder(anchor, {
    width: window.innerWidth,
    height: window.innerHeight,
    menuWidth: menu.offsetWidth,
    menuHeight: menu.offsetHeight,
    isPhone: isPhone(),
  });
  Object.assign(menu.style, spot);
}

function followSize(element: HTMLElement, follow: () => void): () => void {
  if (!("ResizeObserver" in window)) return () => {};
  const sizes = new ResizeObserver(follow);
  sizes.observe(element);
  return () => sizes.disconnect();
}

function focusChosen(menu: HTMLElement): void {
  const chosen = menu.querySelector<HTMLElement>('[aria-checked="true"]');
  (chosen ?? menu.querySelector<HTMLElement>(".menu__model"))?.focus();
}

export function usePlacedMenu(desk: Desk, from: PickButton | null) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    const button = from && desk.pickButtons.get(from);
    if (!element || !button) return undefined;
    const chatBox = button.closest<HTMLElement>("[data-box]");
    const placeAgain = () => place(element, button, chatBox);
    placeAgain();
    focusChosen(element);
    const unfollow = followSize(chatBox ?? button, placeAgain);
    window.addEventListener("resize", placeAgain);
    return () => {
      unfollow();
      window.removeEventListener("resize", placeAgain);
    };
  }, [desk, from]);
  return menu;
}
