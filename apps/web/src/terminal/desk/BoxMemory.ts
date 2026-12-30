export class BoxMemory {
  #hadFocus = false;
  #hasMoved = false;
  #focusHandled = 0;

  arrived(box: HTMLElement, refit: () => void): void {
    if (this.#hadFocus) box.focus();
    if (this.#hasMoved) refit();
    this.#hadFocus = false;
  }

  leaving(box: HTMLElement): void {
    this.#hadFocus = document.activeElement === box;
    this.#hasMoved = true;
  }

  focusIfAsked(box: HTMLElement | null, asked: number): void {
    if (this.#focusHandled === asked) return;
    this.#focusHandled = asked;
    box?.focus();
  }
}
