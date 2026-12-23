import { clamp } from "../math/scalar.ts";

const PITCH_LIMIT = 0.9;
const CLICK_TRAVEL = 6;

export type View = {
  yaw: number;
  pitch: number;
  vYaw: number;
  vPitch: number;
  leanX: number;
  leanY: number;
  towardX: number;
  towardY: number;
  isDragging: boolean;
  travelled: number;
};

export function restingView(autoSpin: number): View {
  return {
    yaw: 0,
    pitch: 0,
    vYaw: autoSpin,
    vPitch: 0,
    leanX: 0,
    leanY: 0,
    towardX: 0,
    towardY: 0,
    isDragging: false,
    travelled: 0,
  };
}

function coast(view: View, dt: number, autoSpin: number): void {
  view.vYaw += (autoSpin - view.vYaw) * Math.min(1, dt * 1.4);
  view.vPitch *= Math.pow(0.04, dt);
  view.yaw += view.vYaw * dt;
  view.pitch += view.vPitch * dt;
  view.pitch += (0 - view.pitch) * Math.min(1, dt * 0.7);
  view.pitch = clamp(view.pitch, -PITCH_LIMIT, PITCH_LIMIT);
}

export function stepView(view: View, dt: number, autoSpin: number): void {
  if (!view.isDragging) coast(view, dt, autoSpin);
  view.leanX += (view.towardX - view.leanX) * Math.min(1, dt * 3);
  view.leanY += (view.towardY - view.leanY) * Math.min(1, dt * 3);
}

export function dragView(view: View, dx: number, dy: number, dt: number): void {
  view.travelled += Math.abs(dx) + Math.abs(dy);
  view.yaw += dx * 0.0085;
  view.pitch = clamp(view.pitch + dy * 0.0065, -PITCH_LIMIT, PITCH_LIMIT);
  view.vYaw = (dx * 0.0085) / dt;
  view.vPitch = (dy * 0.0065) / dt;
}

export function wasClick(view: View): boolean {
  return view.travelled < CLICK_TRAVEL;
}

export function isMoving(view: View): boolean {
  return (
    view.isDragging ||
    Math.abs(view.vYaw) > 0.002 ||
    Math.abs(view.vPitch) > 0.002 ||
    Math.abs(view.towardX - view.leanX) > 0.001
  );
}
