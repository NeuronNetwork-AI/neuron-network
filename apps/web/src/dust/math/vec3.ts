import { lerp } from "./scalar.ts";

export type Vec3 = readonly [number, number, number];

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function scale(a: Vec3, by: number): Vec3 {
  return [a[0] * by, a[1] * by, a[2] * by];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function norm(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}

export function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function ringAround(along: Vec3, angle: number): Vec3 {
  const side = norm(cross(along, Math.abs(along[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  return add(scale(side, Math.cos(angle)), scale(cross(along, side), Math.sin(angle)));
}

export function turned([x, y, z]: Vec3, [yaw, pitch, roll]: Vec3): Vec3 {
  const across = x * Math.cos(yaw) + z * Math.sin(yaw);
  const near = z * Math.cos(yaw) - x * Math.sin(yaw);
  const up = y * Math.cos(pitch) - near * Math.sin(pitch);
  const deep = y * Math.sin(pitch) + near * Math.cos(pitch);
  return [
    across * Math.cos(roll) - up * Math.sin(roll),
    across * Math.sin(roll) + up * Math.cos(roll),
    deep,
  ];
}
