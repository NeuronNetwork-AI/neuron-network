import { clamp, easeInOutCubic } from "../math/scalar.ts";
import { blockScene } from "./blockScene.ts";
import { chainScene } from "./chainScene.ts";
import type { Scene, SceneMoment } from "./scene.ts";
import { stepScene } from "./stepScene.ts";

export function sceneAt(level: number, moment: SceneMoment): Scene {
  const whole = Math.min(2, Math.floor(level));
  const through = clamp(level - whole);
  if (whole === 0) return chainScene(easeInOutCubic(through), moment);
  if (whole === 1) return blockScene(easeInOutCubic(through), moment);
  return stepScene(through, moment);
}
