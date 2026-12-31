import { afterEach, expect, it, vi } from "vite-plus/test";
import { createLoop } from "./wakeLoop.ts";

afterEach(() => vi.unstubAllGlobals());

it("draws nothing while it rests, and starts again when woken from it", () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) => frames.push(draw));
  const draw = vi.fn();
  const loop = createLoop(draw, new AbortController().signal);

  loop.rest(true);
  loop.wake();
  expect(frames).toHaveLength(0);

  loop.rest(false);
  frames[0]?.(16);

  expect(draw.mock.calls).toEqual([[16]]);
});
