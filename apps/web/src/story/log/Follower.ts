const NEAR_BOTTOM_PX = 80;
const READER_STILL_SCROLLING_MS = 1200;
const GLIDE_MS = 380;

export type Frames = {
  readonly now: () => number;
  readonly request: (step: (at: number) => void) => number;
  readonly cancel: (frame: number) => void;
  readonly prefersLessMotion: () => boolean;
};

export type ScrollBox = {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
};

const eased = (share: number) => 1 - (1 - share) ** 3;

export class Follower {
  readonly #frames: Frames;
  #box: ScrollBox | null = null;
  #isFollowing = true;
  #isStuck = false;
  #readerAt = -Infinity;
  #glide = 0;

  constructor(frames: Frames) {
    this.#frames = frames;
  }

  readonly attach = (box: ScrollBox | null): void => {
    this.#box = box;
  };

  readonly readerTouched = (): void => {
    this.#readerAt = this.#frames.now();
    this.#frames.cancel(this.#glide);
  };

  readonly scrolled = (): void => {
    if (this.#frames.now() - this.#readerAt < READER_STILL_SCROLLING_MS) {
      this.#isFollowing = this.#isNearBottom();
    }
  };

  restart(): void {
    this.#isFollowing = true;
  }

  beforeGrowing(): void {
    this.#isStuck ||= this.#isFollowing || this.#isNearBottom();
  }

  afterGrowing(): void {
    if (this.#isStuck) this.#glideDown();
    this.#isStuck = false;
  }

  #isNearBottom(): boolean {
    const box = this.#box;
    if (!box) return false;
    return box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_BOTTOM_PX;
  }

  #glideDown(): void {
    const box = this.#box;
    if (!box) return;
    if (this.#frames.prefersLessMotion()) {
      box.scrollTop = box.scrollHeight;
      return;
    }
    this.#frames.cancel(this.#glide);
    this.#step(box, box.scrollTop, this.#frames.now());
  }

  #step(box: ScrollBox, from: number, start: number): void {
    this.#glide = this.#frames.request((at) => {
      const share = Math.min(1, (at - start) / GLIDE_MS);
      const to = box.scrollHeight - box.clientHeight;
      box.scrollTop = from + (to - from) * eased(share);
      if (share < 1) this.#step(box, from, start);
    });
  }
}
