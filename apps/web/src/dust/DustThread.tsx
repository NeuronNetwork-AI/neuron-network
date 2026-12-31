import { DustCanvas } from "./DustCanvas.tsx";
import type { FrameSize, Scene } from "./scene.ts";

const THREAD: Scene = {
  shape: "thread",
  lens: ({ width, height }: FrameSize) => ({
    x: width / 2,
    y: height / 2,
    scale: Math.max(width * 0.5, 420),
  }),
  turn: (seconds) => [0, seconds * 0.18, 0],
};

type DustThreadProps = {
  readonly fireOn: (fire: () => void) => () => void;
};

export function DustThread({ fireOn }: DustThreadProps) {
  return (
    <DustCanvas
      className="dust-thread"
      first={THREAD}
      scene={THREAD}
      share={0.35}
      fireOn={fireOn}
    />
  );
}
