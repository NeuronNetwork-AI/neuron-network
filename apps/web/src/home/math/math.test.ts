import { describe, expect, it } from "vite-plus/test";
import { clipPoint, look, mul, persp } from "./mat4.ts";
import { pchip } from "./pchip.ts";
import { easeInOutCubic, smoothstep } from "./scalar.ts";

describe("easing", () => {
  it("follows the cubic and smooth curves", () => {
    expect([easeInOutCubic(0.25), easeInOutCubic(0.5), easeInOutCubic(0.75)]).toEqual([
      0.0625, 0.5, 0.9375,
    ]);
    expect([smoothstep(1, 3, 0), smoothstep(1, 3, 1.5), smoothstep(1, 3, 9)]).toEqual([
      0, 0.15625, 1,
    ]);
  });

  it("passes through every point of a curve without overshooting", () => {
    const curve = { x: [0, 1, 2], y: [0, 10, 10] };

    expect([pchip(curve, -1), pchip(curve, 1), pchip(curve, 3)]).toEqual([0, 10, 10]);
    expect(pchip(curve, 1.5)).toBe(10);
    expect(pchip(curve, 0.5)).toBeLessThan(10);
  });
});

describe("the camera", () => {
  it("puts what it looks at in the middle of the screen", () => {
    const view = look([0, 0, 5], [0, 0, 0], [0, 1, 0]);
    const camera = mul(persp(2, 1, 10), view);

    const middle = clipPoint(camera, [0, 0, 0]);

    expect(middle).toEqual({ x: 0, y: 0, w: 5 });
  });
});
