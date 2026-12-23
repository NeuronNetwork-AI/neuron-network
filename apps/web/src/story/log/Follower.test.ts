import { describe, expect, test } from "vite-plus/test";
import { Follower } from "./Follower.ts";

function following(prefersLessMotion = true) {
  let now = 10_000;
  const steps: ((at: number) => void)[] = [];
  const follower = new Follower({
    now: () => now,
    request: (step) => steps.push(step),
    cancel: () => {},
    prefersLessMotion: () => prefersLessMotion,
  });
  const box = { scrollTop: 500, scrollHeight: 1000, clientHeight: 500 };
  follower.attach(box);
  const grow = (by: number) => {
    follower.beforeGrowing();
    box.scrollHeight += by;
    follower.afterGrowing();
  };
  const readerScrollsTo = (top: number) => {
    follower.readerTouched();
    box.scrollTop = top;
    follower.scrolled();
    now += 5000;
  };
  return { box, follower, steps, grow, readerScrollsTo };
}

describe("following the newest line", () => {
  test("goes down when a line arrives", () => {
    const { box, grow } = following();

    grow(200);

    expect(box.scrollTop).toBe(1200);
  });

  test("stays put once the reader scrolls up, and follows again from the bottom", () => {
    const { box, grow, readerScrollsTo } = following();

    readerScrollsTo(100);
    grow(200);
    expect(box.scrollTop).toBe(100);

    readerScrollsTo(650);
    grow(200);
    expect(box.scrollTop).toBe(1400);
  });
});

describe("what counts as the reader moving", () => {
  test("does not let a scroll the reader never made stop it", () => {
    const { box, follower, grow } = following();

    box.scrollTop = 0;
    follower.scrolled();
    grow(200);

    expect(box.scrollTop).toBe(1200);
  });

  test("follows again when the story starts over", () => {
    const { box, follower, grow, readerScrollsTo } = following();

    readerScrollsTo(0);
    follower.restart();
    grow(200);

    expect(box.scrollTop).toBe(1200);
  });

  test("glides there for a reader who allows motion", () => {
    const { box, steps, grow } = following(false);

    grow(200);
    expect(box.scrollTop).toBe(500);
    steps.shift()?.(10_380);

    expect(box.scrollTop).toBe(700);
  });
});
