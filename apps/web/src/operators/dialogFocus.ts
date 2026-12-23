export function takeFocusWhenOpened(element: HTMLElement | null): void {
  element?.setAttribute("autofocus", "");
}

export function reachByTab(element: HTMLElement | null): void {
  element?.setAttribute("tabindex", "0");
}
