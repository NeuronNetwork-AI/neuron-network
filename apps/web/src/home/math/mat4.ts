import { cross, dot, norm, sub } from "./vec3.ts";
import type { Vec3 } from "./vec3.ts";

export type Mat4 = readonly number[];

export const FIELD_OF_VIEW = (40 * Math.PI) / 180;
export const TAN_HALF_VIEW = Math.tan(FIELD_OF_VIEW / 2);

export function persp(aspect: number, near: number, far: number): Mat4 {
  const f = 1 / TAN_HALF_VIEW;
  const nf = 1 / (near - far);
  return [
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    0,
    0,
    2 * far * near * nf,
    0,
  ];
}

export function look(eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  const z = norm(sub(eye, target));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  const moved = [-dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, ...moved];
}

export function mul(a: Mat4, b: Mat4): Mat4 {
  return Array.from({ length: 16 }, (_, index) => {
    const column = index - (index % 4);
    const row = index % 4;
    return [0, 1, 2, 3].reduce((sum, k) => sum + (a[k * 4 + row] ?? 0) * (b[column + k] ?? 0), 0);
  });
}

export function clipPoint(vp: Mat4, [x, y, z]: Vec3): { x: number; y: number; w: number } {
  const row = (r: number) =>
    (vp[r] ?? 0) * x + (vp[r + 4] ?? 0) * y + (vp[r + 8] ?? 0) * z + (vp[r + 12] ?? 0);
  return { x: row(0), y: row(1), w: row(3) };
}
