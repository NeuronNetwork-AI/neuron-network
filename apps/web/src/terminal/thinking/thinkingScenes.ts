import type { FrameSize, Scene } from "../../dust/scene.ts";
import type { AnswerPhase } from "./answerPhase.ts";

const underTheAnswer = ({ width, height }: FrameSize) => ({
  x: width / 2,
  y: height * 0.6,
  scale: Math.min(height * 0.19, width * 0.32),
});

const acrossTheScreen = ({ width, height }: FrameSize) => ({
  x: width / 2,
  y: height * 0.62,
  scale: Math.max(width * 0.54, 380),
});

export const SCENES: Readonly<Record<AnswerPhase, Scene>> = {
  resting: { shape: "scattered", lens: underTheAnswer, turn: () => [0, 0, 0] },
  thinking: {
    shape: "ball",
    lens: underTheAnswer,
    turn: (seconds) => [seconds * 0.4, 0.35, 0.3],
  },
  writing: {
    shape: "current",
    lens: acrossTheScreen,
    turn: (seconds) => [0, 0.5 * Math.sin(seconds * 0.35), 0],
  },
};

export const SCENES_AHEAD: readonly Scene[] = [SCENES.thinking, SCENES.writing];
