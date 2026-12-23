import type { Orbit } from "./camera.ts";
import type { Spring } from "./pacing.ts";
import type { ZoomData } from "./zoomData.ts";
import type { Pulse } from "./zoomFrame.ts";

export type ZoomState = {
  readonly orbit: Orbit;
  readonly spring: Spring;
  readonly pulse: Pulse;
  data: ZoomData | null;
  prev: number;
  frame: number;
  isOnScreen: boolean;
  plateDim: number;
};

export function createZoomState(): ZoomState {
  return {
    orbit: { yawOff: 0, yawVel: 0, pitchOff: 0, pitchVel: 0 },
    spring: { level: 0, speed: 0 },
    pulse: { start: -1e9, lastFire: 0, assembleStart: 0 },
    data: null,
    prev: 0,
    frame: 0,
    isOnScreen: false,
    plateDim: 1,
  };
}
