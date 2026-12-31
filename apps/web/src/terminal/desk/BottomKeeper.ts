const NEAR_BOTTOM_PX = 48;

export type ScrollBox = {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
};

export class BottomKeeper {
  #box: ScrollBox | null = null;
  #isStuck = false;

  readonly attach = (box: ScrollBox | null): void => {
    this.#box = box;
  };

  beforeGrowing(): void {
    const box = this.#box;
    if (!box) return;
    this.#isStuck ||= box.scrollTop + box.clientHeight >= box.scrollHeight - NEAR_BOTTOM_PX;
  }

  goToEnd(): void {
    this.#isStuck = true;
  }

  afterGrowing(): void {
    if (this.#isStuck && this.#box) this.#box.scrollTop = this.#box.scrollHeight;
    this.#isStuck = false;
  }
}
