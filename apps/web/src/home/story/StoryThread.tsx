import { DustCanvas } from "../dust/DustCanvas.tsx";
import type { FrameSize, Scene } from "../dust/scene.ts";
import { thread } from "../dust/shapes/thread.ts";

const THREAD: Scene = {
  make: thread,
  lens: ({ width, height }: FrameSize) => ({
    x: width / 2,
    y: height / 2,
    scale: Math.max(width * 0.5, 420),
  }),
  turn: (seconds) => [0, seconds * 0.18, 0],
};

export function StoryThread() {
  return <DustCanvas className="story-thread" first={THREAD} scene={THREAD} share={0.35} />;
}
