import { neuronPicture } from "./neuronPicture.ts";

const FADE_OUT_MS = 1600;

export type Neurons = {
  readonly fire: () => void;
  readonly settle: () => void;
  readonly stop: () => void;
};

export function createNeurons(canvas: HTMLCanvasElement, isStill: boolean): Neurons {
  const draw = neuronPicture(canvas);
  let frame = 0;
  let before = 0;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    clearTimeout(settling);
    cancelAnimationFrame(frame);
  };
  const loop = (now: number) => {
    draw(Math.max(0, now - before) / 1000);
    before = now;
    if (!isStill) frame = requestAnimationFrame(loop);
  };
  const fire = () => {
    stop();
    before = performance.now();
    frame = requestAnimationFrame(loop);
  };
  const settle = () => {
    clearTimeout(settling);
    settling = setTimeout(stop, FADE_OUT_MS);
  };
  return { fire, settle, stop };
}
